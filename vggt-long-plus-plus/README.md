# VGGT-Long++ project page

Static project page for *VGGT-Long++*. The films, figures and interactive point clouds are included. The site runs without a build step or a package install.

## Preview

From this directory, run the following command and open [localhost:8000](http://127.0.0.1:8000/).

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

## Exploring the results

- The page opens on **3D** (2:59). Choose **4D** (1:20) for the π⁴ adaptation. Click the cover to play the selected film or **Explore** to jump to its results.
- Under **VGGT-Long++ × π⁴**, click a scene to play its clip. Videos load only when played.
- Expand a 3D map to adjust point size or turn **Trajectory** on and off. Blue marks the start and red marks the end. On touchscreens, tap a preview to load its 3D data.
- Drag to orbit, Shift-drag to pan, and scroll to zoom. On touchscreens, pinch to zoom and drag with two fingers to pan. With the canvas focused, use the arrow keys, +/− and Home. Escape closes the viewer.
- In the dense comparisons, **Pause** holds the current angle and **Reset** returns to the reference view. On small screens the left column selects the input or a baseline. The right column always shows VGGT-Long++.

## GitHub Pages

The [project page](https://ruixu15.github.io/vggt-long-plus-plus/) is served from the `vggt-long-plus-plus/` directory of [ruixu15.github.io](https://github.com/ruixu15/ruixu15.github.io).

## Figures and data

- **Films.** The 3D cover uses the original `VGGT-Long++-xiaohongshu-cover-en.jpg`. CSS frames the five reconstructions below the printed title so the page can typeset the title once. The π⁴ cover and 1080p60 film come from `video-masters/VGGT-Long++-Pi4-Motion-80s-v2/`. The web encode keeps the original audio and chapter markers. See the [film credits](assets/teaser/pi4-credits.txt).
- **Method.** The pipeline and module visuals use Figures 2, 3, 6 and 7 of the paper.
- **Trajectories.** The nine interactive maps use spatial samples from the full-sequence `final_map.ply` files. Each PLY download contains the displayed sample in its original coordinates. Trajectory overlays use the runs in Figures 4 and S1.
- **π⁴.** The [π⁴ release](https://github.com/ruixu15/vggt-long-plus-plus/blob/main/docs/pi4/README.md) supplies the trajectory means, *Campus by Day* and *San Francisco*. The two additional scenes use the same input frames for the RGB inset, the π³ reconstruction and the π⁴ reconstruction with motion. The colored trails connect consecutive observations of moving points. Playback speed varies to show traffic at crossings and overtaking vehicles.
  - *Kraków* uses frames 6,420–8,459 of drive 01 at 10 Hz (2,040 frames). The poster comes from frame 437 of the 22-second clip.
  - *Golden Gate Bridge* uses the full 1,875-frame bridge drive at 10 Hz. The poster comes from frame 258 of the 21-second clip.
  - Both clips were rendered at 3840 × 2160 and encoded at 1280 × 720, 60 fps. The clips and posters carry the source and license credits below. The original 80-second film retains its own chapters.
- **3D camera paths.** Each benchmark map loads its `assets/trajectories/*.bin` file the first time its trajectory is shown. These files store five vertices per camera on the corresponding point cloud's coordinate grid, followed by one RGB triplet per camera. To regenerate them in the original release workspace, run `python tools/export_cameras.py` with NumPy and Matplotlib. The script checks the `map_cameras.npz` hashes against the supplementary figure records before export.
- **Dense reconstruction.** Each landmark shows the input image and four fused point clouds at a shared viewpoint. All methods use the same confidence percentile and spatial crop. Five landmarks follow Figure S2. The Bodleian-02 street corner uses frame 688 from the teaser. The Oxford Spires chart uses Table S4.
- **In the wild.** Every recorded camera contributes a colored frustum to its city overview. Each numbered detail shows confidence-filtered points from 13 consecutive frames.

The source drives are [Kraków](https://commons.wikimedia.org/wiki/File:City_Driving_4K-_Krak%C3%B3w_Poland_2024.webm) by Relaxing Roads 4K and [San Francisco](https://commons.wikimedia.org/wiki/File:San_Francisco_Downtown_Driving_Tour,_2023_California,_USA._Travel_Guide,_(4K_HDR).webm) by ZERO ONE, both licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

Fonts are served locally. The page uses [Inter](assets/fonts/LICENSE-inter.txt) and an ASCII subset of [Noto Sans ExtraCondensed SemiBold](assets/fonts/LICENSE-noto.txt) for the title on narrow screens.
