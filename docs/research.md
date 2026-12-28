# What already exists

Read in December 2026, from each project's README. Not a benchmark: we did not run them side by side. If a line is wrong or out of date, please correct it.

| Project | What it is good at | Where the picture comes from |
| --- | --- | --- |
| [brag](https://github.com/latent-spaces/brag) | One command, music, share copy. Also uses HyperFrames | Designed scenes about the project |
| [trailerkit](https://github.com/tayyab-ilyas/trailerkit) | Generated score, voice, five styles, exact frames | The interface rebuilt with its real styles |
| [Product Demo Director](https://github.com/crimeacs/product-demo-director) | Narration, score, claim and source hashes, quality checks | Real footage of a web app or terminal, or motion graphics |
| [Launch Video Craft](https://github.com/jammaru/launch-video-craft) | Polished films from real product UI | Your product's UI |
| [make-demo-video](https://github.com/muchuanhung/make-demo-video) | Fast storyboard editing, scene by scene | Computed from the storyboard, not recorded |
| [demo-video-creator](https://github.com/chacha95/demo-video-creator) | Ten kinds of film, voice and music | UI captures and output footage |
| [Product Launch Motion](https://github.com/AbubakrChan/product-launch-motion), [launch-video-skills](https://github.com/acooldora/launch-video-skills) | Launch film from a website address | Motion graphics from site content |
| [onetake](https://github.com/feitangyuan/onetake) | Continuous motion with no cuts | HTML animation, not recorded |
| [VHS](https://github.com/charmbracelet/vhs), [Playback](https://github.com/philsherry/playback) | Scripted terminal recordings | A real terminal |
| [Versioncam](https://github.com/versioncam/versioncam) | Records again on every push and fails when the app no longer matches | Your running app |
| [aidemo](https://github.com/tandryukha/aidemo) | A storyboard replayed the same way in CI | Your running app |
| [scriptcam](https://dev.to/intincrab1/i-turned-my-product-demo-video-into-a-test-37ch) | Playwright demos as tests, changed steps flagged in each pull request | Your running app |
| [Visual Bisect](https://github.com/Yasaswini-ch/Visual_Bisect), [Visect](https://github.com/Lemari-Plastik/Visect-Tool) | Find the commit that changed how a page looks | Screenshots |
| [DiffTape](https://github.com/Hugohong258/difftape), [gitlogue](https://github.com/Jeong-Ryeol/gitlogue) | Turn commits into animations | The source code, not the program running |

## What we took from this

One prompt to a good-looking video is solved, and more than once. Real footage and hashes exist too: Product Demo Director is the closest project to this one and does more with sound and narration than Launch does.

Recording a demo again in CI and failing when it changed is **not** new either. Our first version of this page said we had not found it. That was wrong: Versioncam, aidemo and scriptcam do it.

What we have not found, after searching again on 28 December 2026, is a tool that starts from a **sentence** in a video, finds the commit that made it false, and films the project on both sides of that commit. `git bisect` is the idea underneath, and Visual Bisect and Visect apply it to screenshots. They answer "when did this picture change?". `launch blame` answers "when did what we tell people stop being true?", which needs each sentence to be tied to its proof. Not finding something is weak evidence; if you know one, please open an issue.

Other choices that follow from tying words to proof:

1. The demo script, the takes and the cut are separate files, so words change without filming and takes can be replaced one at a time.
2. The camera is aimed at content. The same aim works on the next version of the output, in a vertical frame, and on two versions side by side.
3. A project that cannot run produces a list of what is missing, not a convincing imitation.

If you want voice, music or a film about an idea more than a working thing, use one of the projects above.
