<h1 align="center">Afterglow</h1>
<p align="center"><em>Letters that reveal themselves in sunlight or moonlight.</em></p>
<p align="center"><a href="https://dearafterglow.pages.dev/">Open a letter</a></p>

<p align="center">
  <img src="docs/moonmail.jpg" width="49%" alt="Mira’s Moonmail envelope with a silver wax seal and a sprig of lavender">
  <img src="docs/sunmail.jpg" width="49%" alt="Sunlight revealing a handwritten reply to Mira">
</p>

Break the wax seal on Mira’s letter. As the paper slides out, drag the moon across the page to uncover her words. Choose **Write back** to preview a reply in **Sunmail** or **Moonmail**.

You can also use the arrow keys on the slider or choose **Read the whole letter**. Afterglow respects reduced motion.

## Run locally

From the repository root, run

```sh
python3 -m http.server 4317 --bind 127.0.0.1
```

Open [Afterglow](http://127.0.0.1:4317/). The site uses plain HTML, CSS and JavaScript with [locally hosted fonts](assets/fonts). There’s no build step.

**Preview only.** Light is simulated. Letters stay in memory and disappear on refresh. Afterglow doesn’t send or save them.
