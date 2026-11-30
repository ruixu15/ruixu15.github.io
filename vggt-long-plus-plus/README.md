# VGGT-Long++ project page

Static project page for *VGGT-Long++*. The teaser, figures and interactive point clouds are included. The site runs without a build step or a package install.

## Preview

From this directory, run the following command and open [localhost:8000](http://127.0.0.1:8000/).

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

## GitHub Pages

The [project page](https://ruixu15.github.io/vggt-long-plus-plus/) is served from the `vggt-long-plus-plus/` directory of [ruixu15.github.io](https://github.com/ruixu15/ruixu15.github.io).

## Figures and data

- **Method.** The pipeline and module visuals use Figures 2, 3, 6 and 7 of the paper.
- **Trajectories.** The nine interactive maps use spatial samples from the full-sequence `final_map.ply` files. Each PLY download contains the displayed sample in its original coordinates. Trajectory overlays use the runs in Figures 4 and S1. The dataset means come from Tables 1 and 2.
- **Dense reconstruction.** Each landmark shows the input image and four fused point clouds at a shared viewpoint. All methods use the same confidence percentile and spatial crop. Five landmarks follow Figure S2. The Bodleian-02 street corner uses frame 688 from the teaser. The Oxford Spires chart uses Table S4.
- **In the wild.** Every recorded camera contributes a colored frustum to its city overview. Each numbered detail shows confidence-filtered points from 13 consecutive frames.

The source drives are [Kraków](https://commons.wikimedia.org/wiki/File:City_Driving_4K-_Krak%C3%B3w_Poland_2024.webm) by Relaxing Roads 4K and [San Francisco](https://commons.wikimedia.org/wiki/File:San_Francisco_Downtown_Driving_Tour,_2023_California,_USA._Travel_Guide,_(4K_HDR).webm) by ZERO ONE, both licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Inter is distributed under its [included font license](assets/fonts/LICENSE-inter.txt).
