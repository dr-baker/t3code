# Cool things on my T3 Code fork

I keep my changes to [T3 Code](https://github.com/pingdotgg/t3code) on the [personal branch](https://github.com/dr-baker/t3code/tree/personal).

- **Rewrite council.** Ever wish you could reroll a model’s answer and get something you actually want to read? The council opens a few side chats. Pick the rewrite you like and it drops back into the main chat.
- **Side-by-side model runs.** Did you know you can Shift-click to send one prompt to several models in T3 Code? Neither did I. Now you can see all those chats side by side in one thread without cluttering your sidebar.
- **Thread watches.** Like PR watches, but for threads. Turn on babysitting and Neon can look over Astra’s shoulder in case it gets into a death spiral.
- **Arc-ish pinned threads.** Pins collapse down to icons. Nice for your orchestrator or that one thread you’ve kept alive for weeks.
- **Cost estimates.** See what a turn or a whole thread would cost at API rates. In case you have to cost-optimize at work :/
- **Mac trackpad navigation.** Swipe back and forward through threads and watch the next one slide into view. It’s buttery.

![Three models rewriting the same answer in side chats](.github/readme/rewrite-council.png)

## Try it

With [Vite+](https://viteplus.dev/guide/) installed, run the desktop app from source:

```sh
git clone -c core.longpaths=true -b personal https://github.com/dr-baker/t3code.git
cd t3code
vp i
vp run dev:desktop
```

## Already have a T3 Code fork?

From the branch you want to build on, try my changes on a fresh branch:

```sh
git switch -c try-daniels-fork
git pull --no-rebase --no-ff https://github.com/dr-baker/t3code.git personal
```

That brings in the whole branch, including its upstream updates. If Git reports conflicts, resolve them or run `git merge --abort`. After merging, run `vp i` and `vp run dev:desktop`.
