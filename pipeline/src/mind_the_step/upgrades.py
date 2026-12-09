"""S7 (What would fix it): which stations to make step-free next (plan §5.7, RQ4).

An upgrade makes a station fully step-free: every line's platforms reachable from the street,
and every change between its lines step-free. In the network model that switches on the
station's step-free entry, exit and change edges (model.Graph.labels), with the calibrated
step-free times; nothing else changes.

The penalty is S4's (equity.py): for every London MSOA in reach of the tube, the weighted mean
extra minutes of its tube journeys step-free, censored at CAP_MINUTES. The value of a set of
upgrades is how much it lowers that penalty, summed over neighbourhoods with a weight per
neighbourhood (plan §5.7: demand × (1 + α·disability + β·deprivation)):

- `people`: residents;
- `disability`: residents × (1 + 2 × the neighbourhood's percentile of disability share);
- `deprivation`: residents × (1 + 2 × its percentile of IMD score).

Each strategy is solved greedily for k = 1..K_MAX: every round, every remaining candidate is
scored exactly with the model, given the stations already chosen, so the picks form an order
in which to build. (Lazy evaluation, which reuses earlier gains as upper bounds, is not used:
it assumes a station's gain can only shrink as others are chosen, and here it can grow, for
example when an upgrade completes a step-free route with one chosen earlier.) The greedy
choice is checked (`--check`) by exhaustive search on a reduced instance and by a swap local
search on the full problem, started from the greedy set and from TfL's list. TfL's own list
(12 stations announced in 2024, and South Kensington) is evaluated the same way, in the order
that suits it best, for comparison. Sweeps of α (disability) and β (deprivation) trace the
trade-off between minutes for everyone and minutes for disabled residents, or for the most
deprived fifth.

    uv run python -m mind_the_step.upgrades --raw <data-branch>/equity/raw \\
        --snapshot <data-branch>/snapshots/2026-10-19 \\
        --topology ../data/tfl-station-topology/2026-10-20 \\
        --model ../data/model/network-model-v1.json \\
        --network ../apps/website/public/data/network.json \\
        --pulse ../apps/website/public/data/pulse.json --out upgrades.json
"""

from __future__ import annotations

import argparse
import itertools
import json
import multiprocessing
import os
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.stats import spearmanr

from .equity import (
    CAP_MINUTES,
    REACH_KM,
    access_minutes,
    destination_weights,
    door_to_station,
    knn_weights,
    morans_i,
    read_areas,
)
from .model import PARAMS, Graph, build_graph, read_adjacency
from .residuals import whole_network_step_free
from .topology import line_access, read_topology

K_MAX = 20
HELPED_MINUTES = 5.0
TFL_2024 = [
    "940GZZLUALP",  # Alperton
    "940GZZLUASG",  # Arnos Grove
    "940GZZLUCSD",  # Colliers Wood
    "940GZZLUCXY",  # Croxley
    "940GZZLUEAE",  # Eastcote
    "940GZZLUEFY",  # East Finchley
    "940GZZLUNDN",  # Neasden
    "940GZZLUNAN",  # North Acton
    "940GZZLUNOW",  # Northwood
    "940GZZLUTBY",  # Tooting Broadway
    "940GZZLUTNG",  # Turnham Green
    "940GZZLUWHP",  # West Hampstead
]
SOUTH_KENSINGTON = "940GZZLUSKS"
STRATEGIES = {"people": (0.0, 0.0), "disability": (2.0, 0.0), "deprivation": (0.0, 2.0)}
SWEEP = (0.0, 0.5, 1.0, 2.0, 4.0, 8.0, 16.0)


@dataclass
class Upgrader:
    """The step-free penalty of every area for any set of upgraded stations."""

    graph: Graph  # every station's step-free edges present
    base: np.ndarray  # edges in today's step-free network
    owner: np.ndarray  # station an access or transfer edge belongs to, '' otherwise
    weights: np.ndarray  # edge minutes
    walk: np.ndarray  # area x station walking minutes (inf beyond reach)
    standard: np.ndarray  # area x station standard minutes
    destinations: np.ndarray  # station weights, summing to 1
    # Station x station step-free minutes on today's whole network (residuals.py), or None
    # for the tube alone. A step-free traveller takes the faster of it and the tube.
    alternative: np.ndarray | None = None

    def extra(self, upgraded: frozenset[str]) -> np.ndarray:
        """Each area's weighted mean extra minutes, step-free over standard, censored.
        Cached: the strategies share most of the sets they try."""
        cache = self.__dict__.setdefault("_cache", {})
        if upgraded not in cache:
            cache[upgraded] = self._extra(upgraded)
        return cache[upgraded]

    def tube_between(self, upgraded: frozenset[str]) -> np.ndarray:
        """Station x station step-free tube minutes with `upgraded` made step-free."""
        mask = self.base | np.isin(self.owner, list(upgraded))
        g = self.graph
        matrix = csr_matrix(
            (np.maximum(self.weights[mask], 1e-6), (g.src[mask], g.dst[mask])),
            shape=(g.n_nodes, g.n_nodes),
        )
        return dijkstra(matrix, directed=True, indices=g.street)[:, g.street]

    def _extra(self, upgraded: frozenset[str]) -> np.ndarray:
        between = self.tube_between(upgraded)
        if self.alternative is not None:
            between = np.minimum(between, self.alternative)
        step_free = self._door(between)
        std = np.minimum(self.standard, CAP_MINUTES)
        return (np.minimum(step_free, CAP_MINUTES) - std) @ self.destinations

    def _door(self, between: np.ndarray) -> np.ndarray:
        """door_to_station over each area's walkable stations only (a few dozen, not all):
        the same result, much faster, which the greedy search needs."""
        if not hasattr(self, "_nearby"):
            finite = np.isfinite(self.walk)
            width = max(int(finite.sum(axis=1).max()), 1)
            order = np.argsort(~finite, axis=1, kind="stable")[:, :width]
            self._nearby = order
            self._nearby_walk = np.take_along_axis(self.walk, order, axis=1)
        # areas x nearby x stations, then the best boarding station.
        return (self._nearby_walk[:, :, None] + between[self._nearby]).min(axis=1)


def percentile(values: np.ndarray) -> np.ndarray:
    """Each value's rank among `values`, scaled to 0..1."""
    return np.argsort(np.argsort(values)) / max(len(values) - 1, 1)


def area_weights(residents: np.ndarray, d: np.ndarray, m: np.ndarray, alpha: float, beta: float):
    return residents * (1 + alpha * d + beta * m)


# The upgrader the worker processes score sets with (inherited when they fork).
_FORKED: dict = {}


def _forked_extra(upgraded: frozenset[str]) -> np.ndarray:
    return _FORKED["upgrader"]._extra(upgraded)


def penalties(
    upgrader, sets: list[frozenset[str]], workers: int = 1, store: bool = True
) -> list[np.ndarray]:
    """upgrader.extra for many sets, the ones not already cached computed in `workers`
    processes. With store=False the new results are not cached (local search tries thousands
    of sets once each)."""
    cache = upgrader.__dict__.setdefault("_cache", {})
    todo = list(dict.fromkeys(s for s in sets if s not in cache))
    if todo:
        compute = getattr(upgrader, "_extra", upgrader.extra)
        if workers > 1 and len(todo) > workers and hasattr(upgrader, "_extra"):
            _FORKED["upgrader"] = upgrader
            with multiprocessing.get_context("fork").Pool(workers) as pool:
                done = pool.map(_forked_extra, todo, chunksize=max(1, len(todo) // (4 * workers)))
        else:
            done = [compute(s) for s in todo]
        fresh = dict(zip(todo, done, strict=True))
        if store:
            cache.update(fresh)
    else:
        fresh = {}
    return [cache[s] if s in cache else fresh[s] for s in sets]


def greedy(
    upgrader: Upgrader,
    candidates: list[str],
    weights: np.ndarray,
    k_max: int,
    now: np.ndarray,
    workers: int = 1,
) -> list[tuple[str, np.ndarray]]:
    """Greedy: k_max times, pick the station whose upgrade, added to those already chosen,
    lowers the weighted penalty most. Every remaining candidate is re-scored every round.
    Returns each pick with the areas' penalty after it."""
    chosen: frozenset[str] = frozenset()
    picks = []
    for _ in range(k_max):
        rest = [s for s in candidates if s not in chosen]
        after = penalties(upgrader, [chosen | {s} for s in rest], workers)
        gains = [float(weights @ (now - a)) for a in after]
        best = int(np.argmax(gains))
        chosen = chosen | {rest[best]}
        picks.append((rest[best], after[best]))
    return picks


def local_search(
    upgrader: Upgrader,
    start: list[str],
    candidates: list[str],
    weights: np.ndarray,
    now: np.ndarray,
    workers: int = 1,
) -> tuple[list[str], float, list[tuple[str, str, float]]]:
    """Swap local search: try replacing each chosen station with each one outside the set,
    make the best swap that raises the weighted saving, and repeat until none does. Returns
    the final set, its weighted saving, and the swaps made (out, in, saving after)."""
    current = list(start)
    value = float(weights @ (now - penalties(upgrader, [frozenset(current)], workers)[0]))
    swaps = []
    while True:
        moves = [(i, c) for i in range(len(current)) for c in candidates if c not in current]
        sets = [frozenset(current[:i] + [c] + current[i + 1 :]) for i, c in moves]
        after = penalties(upgrader, sets, workers, store=False)
        values = [float(weights @ (now - a)) for a in after]
        best = int(np.argmax(values))
        if values[best] <= value * (1 + 1e-9):
            return current, value, swaps
        i, c = moves[best]
        swaps.append((current[i], c, values[best]))
        current[i], value = c, values[best]


def best_order(
    upgrader: Upgrader,
    stations: list[str],
    weights: np.ndarray,
    now: np.ndarray,
    workers: int = 1,
):
    """Greedy order within a fixed list: how TfL's list would best be sequenced."""
    return greedy(upgrader, stations, weights, len(stations), now, workers)


def exhaustive(
    upgrader: Upgrader, candidates: list[str], weights: np.ndarray, k: int, now: np.ndarray
) -> tuple[frozenset[str], float]:
    best, best_value = frozenset(), -np.inf
    for combo in itertools.combinations(candidates, k):
        value = float(weights @ (now - upgrader.extra(frozenset(combo))))
        if value > best_value:
            best, best_value = frozenset(combo), value
    return best, best_value


def summarise(
    now: np.ndarray,
    after: np.ndarray,
    residents: np.ndarray,
    disabled: np.ndarray,
    deprived: np.ndarray,
) -> dict:
    saved = now - after
    return {
        # Minutes off the average resident's step-free tube journey penalty.
        "savedEveryone": round(float(saved @ residents / residents.sum()), 3),
        "savedDisabled": round(float(saved @ disabled / disabled.sum()), 3),
        "savedDeprived": round(
            float(saved[deprived] @ residents[deprived] / residents[deprived].sum()), 3
        ),
        "helped": int(residents[saved >= HELPED_MINUTES].sum()),
        "helpedDisabled": int(disabled[saved >= HELPED_MINUTES].sum()),
    }


def build(
    areas: list[dict],
    network: dict,
    adjacency: dict,
    topology_dir: Path,
    params: dict[str, float],
    pulse: dict,
    check: bool = False,
    whole_network: tuple[Path, Path] | None = None,
    workers: int = 1,
) -> dict:
    """The plans. With `whole_network` (planner records, NaPTAN bus stops), a step-free
    traveller may also use what the rest of today's network offers (residuals.py), so an
    upgrade counts only where its new tube route beats that."""
    theta = np.array([params[name] for name in PARAMS])
    topology = read_topology(topology_dir)
    access = line_access(topology.platforms)
    status = {s["id"]: s["stepFree"] for s in network["stations"]}
    names = {s["id"]: s["name"] for s in network["stations"]}

    standard_graph = build_graph(network, adjacency)
    # Every station-line step-free, every change allowed: the graph upgrades draw from.
    everything = build_graph(network, adjacency, {k: True for k in _station_lines(adjacency)})
    base = np.array(
        [
            not label
            or (label[0] == "access" and access.get((label[1], label[2])) is True)
            or (label[0] == "transfer" and tuple(label[1:]) in topology.transfers)
            for label in everything.labels
        ]
    )
    owner = np.array([label[1] if label else "" for label in everything.labels])

    walk, nearest_km = access_minutes(areas, network, params["walk_pace"])
    reached = nearest_km <= REACH_KM
    walk = walk[reached]
    inside = [a for a, r in zip(areas, reached, strict=True) if r]
    every = list(range(len(standard_graph.stations)))
    standard = door_to_station(walk, standard_graph.times(theta, every))
    destinations = destination_weights(pulse, standard_graph.stations)
    upgrader = Upgrader(
        everything,
        base,
        owner,
        everything.features @ theta,
        walk,
        standard,
        destinations / destinations.sum(),
    )
    residents_all = np.array([a["residents"] for a in inside], dtype=float)
    tube_only = None
    if whole_network is not None:
        tube_only = _tube_only_summary(
            upgrader, inside, network, residents_all, names, status, workers
        )
        records, stops = whole_network
        upgrader.alternative = whole_network_step_free(
            records,
            stops,
            network,
            pulse,
            standard_graph.stations,
            standard_graph.times(theta, every),
            upgrader.tube_between(frozenset()),
        )
        upgrader.__dict__.pop("_cache", None)
    now = upgrader.extra(frozenset())

    residents = np.array([a["residents"] for a in inside], dtype=float)
    disabled = np.array([a["disabled"] for a in inside], dtype=float)
    imd = np.array([a["imd"] for a in inside])
    d = percentile(disabled / residents)
    m = percentile(imd)
    deprived = imd >= np.quantile(imd, 0.8)
    candidates = sorted(s for s in names if status[s] != "full" and s in owner)

    def summary(after: np.ndarray) -> dict:
        return summarise(now, after, residents, disabled, deprived)

    strategies = {}
    for name, (alpha, beta) in STRATEGIES.items():
        weights = area_weights(residents, d, m, alpha, beta)
        picks = greedy(upgrader, candidates, weights, K_MAX, now, workers)
        strategies[name] = [
            {"station": s, "name": names[s], **summary(after)} for s, after in picks
        ]
        print(name, [p["name"] for p in strategies[name][:10]], file=sys.stderr)

    people = area_weights(residents, d, m, 0, 0)
    tfl_list = [s for s in TFL_2024 if s in candidates]
    tfl = [
        {"station": s, "name": names[s], **summary(after)}
        for s, after in best_order(upgrader, tfl_list, people, now, workers)
    ]
    with_skx = upgrader.extra(frozenset(tfl_list) | {SOUTH_KENSINGTON})

    # Trade-offs at k = 10: increasing weight on disability share (alpha), then on
    # deprivation (beta).
    def sweep(key: str) -> list[dict]:
        rows = []
        for weight in SWEEP:
            alpha, beta = (weight, 0.0) if key == "alpha" else (0.0, weight)
            picks = greedy(
                upgrader, candidates, area_weights(residents, d, m, alpha, beta), 10, now, workers
            )
            rows.append({key: weight, "stations": [s for s, _ in picks], **summary(picks[-1][1])})
        return rows

    # Per-area minutes saved after k picks, for the map: k = 5, 10, 12 (as many as TfL's
    # list) and 20.
    shown_k = (5, 10, 12, 20)
    area_saved = {
        name: {
            str(k): [
                round(float(v), 1)
                for v in now - upgrader.extra(frozenset(p["station"] for p in picks[:k]))
            ]
            for k in shown_k
        }
        for name, picks in strategies.items()
    }

    result = {
        "basis": "tube only" if whole_network is None else "whole network (bus-fallback-v1)",
        "tubeOnly": tube_only,
        "params": {"kMax": K_MAX, "helpedMinutes": HELPED_MINUTES, "shownK": list(shown_k)},
        "now": {
            "everyone": round(float(now @ residents / residents.sum()), 2),
            "disabled": round(float(now @ disabled / disabled.sum()), 2),
            "notDisabled": round(
                float(now @ (residents - disabled) / (residents - disabled).sum()), 2
            ),
            # S4's two findings, re-tested on this basis: disability share and the penalty,
            # and the penalty's spatial clustering (same 8-neighbour weights as equity.py).
            "spearmanDisabledShare": round(
                float(spearmanr(now, disabled / residents).statistic), 3
            ),
            "moransI": round(
                morans_i(
                    now,
                    knn_weights(
                        np.array([a["lat"] for a in inside]), np.array([a["lon"] for a in inside])
                    ),
                ),
                3,
            ),
        },
        "candidates": len(candidates),
        "strategies": strategies,
        "tfl": tfl,
        "tflWithSouthKensington": summary(with_skx),
        "sweeps": {"disability": sweep("alpha"), "deprivation": sweep("beta")},
        "areas": [
            {"code": a["code"], "lon": round(a["lon"], 4), "lat": round(a["lat"], 4)}
            for a in inside
        ],
        "areaSaved": area_saved,
        "stations": {
            s: {"name": names[s], "lon": st["lon"], "lat": st["lat"], "stepFree": status[s]}
            for st in network["stations"]
            for s in [st["id"]]
        },
    }

    if check:
        weights = people
        per_resident = residents.sum()
        # 1. Exhaustive search on a reduced instance: the 12 best single upgrades, k = 3.
        singles = sorted(
            candidates, key=lambda s: -float(weights @ (now - upgrader.extra(frozenset({s}))))
        )[:12]
        exact, exact_value = exhaustive(upgrader, singles, weights, 3, now)
        greedy3 = greedy(upgrader, singles, weights, 3, now)
        greedy_value = float(weights @ (now - greedy3[-1][1]))
        # 2. Swap local search on the full problem, people first, k = 12: from the greedy set
        # and from TfL's list. Reaching the same set from both is evidence it is near the best.
        greedy12 = [p["station"] for p in strategies["people"][:12]]
        greedy12_value = float(weights @ (now - upgrader.extra(frozenset(greedy12))))
        searches = {}
        for start_name, start in (("fromGreedy", greedy12), ("fromTfl", tfl_list)):
            final, value, swaps = local_search(upgrader, start, candidates, weights, now, workers)
            searches[start_name] = {
                "stations": sorted(final),
                "saved": round(value / per_resident, 3),
                "swaps": [
                    {"out": names[o], "in": names[i], "saved": round(v / per_resident, 3)}
                    for o, i, v in swaps
                ],
            }
            print("local search", start_name, json.dumps(searches[start_name]), file=sys.stderr)
        best = max(searches.values(), key=lambda s: s["saved"])
        result["check"] = {
            "exhaustive": {
                "pool": len(singles),
                "k": 3,
                "greedyShareOfOptimum": round(greedy_value / exact_value, 4),
                "sameSet": exact == frozenset(s for s, _ in greedy3),
            },
            "localSearch": {
                "k": 12,
                "greedySaved": round(greedy12_value / per_resident, 3),
                **searches,
                "sameSet": searches["fromGreedy"]["stations"] == searches["fromTfl"]["stations"],
                "greedyShareOfBest": round(greedy12_value / per_resident / best["saved"], 4),
            },
        }
    return result


def _tube_only_summary(upgrader, inside, network, residents, names, status, workers=1) -> dict:
    """TfL's 12 and the people-first 12 on the tube alone, for comparison."""
    disabled = np.array([a["disabled"] for a in inside], dtype=float)
    imd = np.array([a["imd"] for a in inside])
    deprived = imd >= np.quantile(imd, 0.8)
    now = upgrader.extra(frozenset())
    candidates = sorted(s for s in names if status[s] != "full" and s in upgrader.owner)
    ours = greedy(upgrader, candidates, residents, len(TFL_2024), now, workers)
    tfl = frozenset(s for s in TFL_2024 if s in candidates)
    return {
        "now": round(float(now @ residents / residents.sum()), 2),
        "people12": {
            "stations": [names[s] for s, _ in ours],
            **summarise(now, ours[-1][1], residents, disabled, deprived),
        },
        "tfl12": summarise(now, upgrader.extra(tfl), residents, disabled, deprived),
    }


def _station_lines(adjacency: dict[str, set[tuple[str, str]]]) -> set[tuple[str, str]]:
    return {(s, line) for line, pairs in adjacency.items() for pair in pairs for s in pair}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--raw", type=Path, required=True, help="equity/raw on the data branch")
    parser.add_argument("--snapshot", type=Path, required=True, help="snapshots/<date> dir")
    parser.add_argument("--topology", type=Path, required=True, help="tfl-station-topology/<date>")
    parser.add_argument("--model", type=Path, required=True, help="network-model-v1.json")
    parser.add_argument("--network", type=Path, required=True, help="network.json")
    parser.add_argument("--pulse", type=Path, required=True, help="pulse.json (NUMBAT entries)")
    parser.add_argument("--out", type=Path, required=True, help="output JSON")
    parser.add_argument("--check", action="store_true", help="greedy against exhaustive search")
    parser.add_argument("--records", type=Path, help="planner records, for the whole network")
    parser.add_argument("--stops", type=Path, help="NaPTAN bus stops, for the whole network")
    parser.add_argument(
        "--workers", type=int, default=os.cpu_count() or 1, help="processes scoring candidates"
    )
    args = parser.parse_args(argv)

    network = json.loads(args.network.read_text(encoding="utf-8"))
    model = json.loads(args.model.read_text(encoding="utf-8"))
    pulse = json.loads(args.pulse.read_text(encoding="utf-8"))
    adjacency = read_adjacency(args.snapshot, {s["id"] for s in network["stations"]})
    areas = read_areas(args.raw)
    whole = (args.records, args.stops) if args.records and args.stops else None
    report = build(
        areas,
        network,
        adjacency,
        args.topology,
        model["params"],
        pulse,
        check=args.check,
        whole_network=whole,
        workers=args.workers,
    )
    result = {
        "source": {
            "description": "Greedy station upgrades against the S4 step-free penalty",
            "attribution": "Contains National Statistics data © Crown copyright and database "
            "right 2025; Powered by TfL Open Data",
        },
        **report,
    }
    args.out.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")
    for name in ("people", "disability", "deprivation"):
        print(name, json.dumps(result["strategies"][name][11]), file=sys.stderr)
    print("tfl", json.dumps(result["tfl"][-1]), file=sys.stderr)
    print("tfl+sks", json.dumps(result["tflWithSouthKensington"]), file=sys.stderr)
    for key, rows in result["sweeps"].items():
        keep = ("savedEveryone", "savedDisabled", "savedDeprived", "helped")
        print(key, json.dumps([[r[k] for k in keep] for r in rows]), file=sys.stderr)
    print("check", json.dumps(result.get("check")), file=sys.stderr)
    print(
        "now",
        json.dumps(result["now"]),
        "tube only",
        json.dumps(result["tubeOnly"]),
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
