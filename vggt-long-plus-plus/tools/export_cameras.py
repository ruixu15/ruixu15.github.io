"""Rebuild the optional camera layers from the paper runs with NumPy and Matplotlib."""

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from matplotlib import colormaps

SITE = Path(__file__).resolve().parents[1]
EXPERIMENTS = SITE.parent / "experiments"
RUNS = EXPERIMENTS / "paper/paper_20261110_online_geometry/runs/full"
RECORDS = EXPERIMENTS / "figures/supplement_full_sequences_20261120/display_range/records"
SCENES = {
    "kitti-00": ("kitti", "00"),
    "kitti-02": ("kitti", "02"),
    "kitti-05": ("kitti", "05"),
    "bodleian-02": ("oxford_spires", "bodleian-library-02"),
    "christ-church-05": ("oxford_spires", "christ-church-05"),
    "observatory-01": ("oxford_spires", "observatory-quarter-01"),
    "campus-1": ("vbr", "campus_train1"),
    "ciampino-1": ("vbr", "ciampino_train1"),
    "colosseo-0": ("vbr", "colosseo_train0"),
}


def export(name, dataset, sequence):
    record = json.loads((RECORDS / dataset / f"{sequence}.json").read_text())
    source = RUNS / dataset / f"seq_{sequence}" / "map_cameras.npz"
    if hashlib.sha256(source.read_bytes()).hexdigest() != record["poses_sha256"]:
        raise ValueError(f"Camera poses differ from the paper run for {name}")
    with np.load(source) as cameras:
        poses = cameras["poses"]
        intrinsics = cameras["normalized_intrinsics"]
        np.testing.assert_array_equal(cameras["frame_ids"], np.arange(record["cameras"]))

    # Use the same normalized image corners, display depth and time colors as the supplement.
    corners = np.array([[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]])
    rays = np.linalg.inv(intrinsics) @ corners.T
    depth = record["frusta"]["display_depth_m"] / record["display_scale_m"]
    centers = poses[:, :3, 3:4]
    world = centers + poses[:, :3, :3] @ (rays * depth / rays[:, 2:3])
    vertices = np.concatenate([centers, world], axis=2).transpose(0, 2, 1)
    colors = colormaps["turbo"](np.linspace(.08, .92, len(poses)))[:, :3]

    # Reuse the point cloud's quantization grid. Five xyz vertices per pose, then all RGBs.
    with gzip.open(SITE / "assets/clouds" / f"{name}.points.gz", "rb") as packet:
        header = packet.read(8)
        cloud = json.loads(packet.read(int.from_bytes(header[4:], "little")))
    grid = np.rint((vertices - cloud["origin"]) / cloud["step"])
    if not np.all((grid >= 0) & (grid <= 65535)):
        raise ValueError(f"Camera vertices outside the point cloud bounds for {name}")
    data = grid.astype("<u2").tobytes() + np.rint(colors * 255).astype("u1").tobytes()
    (SITE / "assets/trajectories" / f"{name}.bin").write_bytes(data)
    print(f"{name}: {len(poses):,} frames, {len(data):,} bytes")


if __name__ == "__main__":
    for scene, (benchmark, seq) in SCENES.items():
        export(scene, benchmark, seq)
