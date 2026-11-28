---
title: "How I accidentally made a horror game instead of a video"
description: "A corridor tech demo built to explain horror dials grew into a finished game set in a Yorkshire hospital, after playtesters said it wasn't scary."
summary: "I set out to make a video about horror games using a corridor tech demo, but playtesters said a two to three minute corridor wasn't scary. Making it longer turned it into a finished horror game set in a Yorkshire hospital, with nights that change between playthroughs, over 90 hidden interactions and non-Euclidean corridors. The lesson: horror and stories both need time."
date: 2026-11-28
---
I set out to make a YouTube video about horror games. I ended up making one.

## The idea

It started as a simple idea: a corridor, and then a turn. I wanted to make a video about horror in video games, in particular the different types of horror, and how moving a dial up or down can completely change the way a game feels to play.

But how do you actually show that to people? I could find examples from loads of different horror games and clip them all together, but it's quite a hard comparison. If I wanted to show how a simple lighting change can completely transform the feel of a scene, I realised I'd have to program my own tech demo.

So if I could show how a simple grey box could be changed to make you feel scared, I thought I might just have something people would enjoy. There was only one problem though. I underestimated just how much I enjoy making things.

## Humble beginnings

So I had a tech demo, I had a script, and I was ready to get the thing recorded and edited together. But right before I was about to do that, I had a thought. What if it's not even scary?

If I'm going to tell people what does and doesn't make a game scary, I should probably get someone to play my tech demo first and give their thoughts. Just to be clear, I did play my own demo, extensively. But it's a unique sort of problem as a game developer.

You play your own creation so much that it starts to lose all of its meaning, like when you say a word over and over again and it stops looking like a word. There's actually a name for that, semantic satiation. Psychologists describe it as a temporary loss of meaning after you repeat a word lots of times.

So, to work out if my dials for turning up the horror in my corridor were actually scary, I asked my wife, who is not a video gamer, and my friend, who very much is, to play through it and give their feedback.

The feedback was not positive. My wife said it was basically not scary at all. My friend said pretty much the same, with the added thought that it wasn't long enough for the tension to build up. And to be fair, he was right.

The tech demo was only ever designed to be a couple of runs down a corridor, lasting about two to three minutes. That's basically no time at all to set the player up for the whole feeling I wanted.

## The game

So the solution, I thought, is that it needs to be longer. But how do you make a game longer? I thought the best way would be to do something I really enjoy doing, writing a story.

And I wasn't the first to hit this. Valve said early Portal had no GLaDOS, and the playtest response they kept getting was basically, this is really fun, but when does the game start?

So I did what I said I would. I wrote a story, without an ending yet, and then started to add more and more to my demo. The dials I had baked into the original demo actually became really important jumping-off points as I was building it out, and I decided to tackle them in sequence.

For example, what is the setting? Should there be music? Where should the camera sit? I did briefly experiment with doing the camera Resident Evil style, but it was just nauseating to play.

I decided my story would centre around a hospital in Yorkshire, where something horrible had happened in the past. The game slowly started to form around the story.

Eventually one corridor became a corridor and a ward, then side rooms, then dialogue, then events and triggers, then a whole system for unlocking areas of the game on a second playthrough. In the end I had something playable that would take about 20 minutes to complete, but something felt missing.

## The rewrites

At this point I still hadn't figured out how to end the story. I literally could not finish the game because I had no ending. Not for lack of trying, either. I'd gone through tons of endings and none of them felt satisfying.

And then I realised it was the same problem as before. Just like a tech demo can't scare you in two minutes, you can't tell a satisfying story in 20 minutes of gameplay. Like a good wine, it needs time to breathe.

So I went back to the drawing board on the story and started to seriously reshape it. For starters, there wasn't enough mystery. Why is the player here? Who are they? What did they do?

All of these were answered very succinctly in the first version of the game, but that doesn't make a game intriguing and fun. Video games have a unique ability that films don't. You can let the player choose how they discover a story. So rather than telling it to them, I wanted the player to seek it out themselves.

I started making conscious choices to cut dialogue and explanations wherever I could reasonably give the player the tools to figure it out in-game. This turned my short one-shot game into a complex set of interconnected rooms and conversations. The player pieces the whole story together themselves, either by discovery or by playing through the game multiple times.

And if I'm being honest, this theme of discovery sort of got a hold of me. I've ended up building a whole Easter egg system inside the game for players who want to get really deep into the lore and backstory. There are over 90 unique interactions and hidden things you can do.

## On repeat

I also made a decision at this point to make sure there's an incentive to play the game again. So rather than taking place over a single playthrough, the whole game continuously changes between playthroughs. Night 4 is not the same as night 1. In fact, it gets crazier and more far-fetched.

Without spoiling too much, the story is about memories and whether we have the ability to change them. Much like the corridor from the tech demo that goes round and round, changing a little each time the dials move, so does the game. Each night reveals more, makes more available, and changes how you see the unfolding story.

This idea of repetition also plays a central role in how I built the game. Lots of simple spaces are re-imagined when you see them a second, third or fourth time. And I'm making full use of non-Euclidean geometry, so the hospital literally bends around you as you move through it.

After playing Antichamber, I've absolutely loved the idea of non-Euclidean geometry, but it's always seemed like a hard thing to pull off. So I wondered if I could have the player walk to the end of a corridor and come back in through the start.

The trick is that you stack two copies of the corridor next to each other and flip the player between them, which means rendering lots of copies of things. It ended up being a very technical challenge, and really, really hard to test.

## Conclusion

So where am I at now? Well, the game is finished. And looking back, I kept running into the same problem. A two-minute corridor couldn't scare anyone, and a 20-minute story couldn't satisfy anyone.

To be fair, The Exit 8 calls itself a short walking simulator, inspired by Japanese underground passageways and liminal spaces. But its developer said he deliberately kept it borderline horror, more on the unsettling side, which is why the player never gets killed.

Horror and stories both need time, and that's the biggest thing I learned from accidentally making a game.

## Sources

- [Valve reflects on The Orange Box, ten years later (PC Gamer)](https://pcgamer.com/uk/valve-reflects-on-the-orange-box-ten-years-later)
- [Electrocortical N400 Effects of Semantic Satiation (Frontiers in Psychology (Ströberg, Andersen & Wiens, Stockholm University), via PubMed Central)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5770629/)
- [The Exit 8 on Steam (Valve (Steam store page, text by KOTAKE CREATE / PLAYISM))](https://store.steampowered.com/app/2653790/The_Exit_8/)
- [The Exit 8 dev reveals how he made a top-selling Steam game in UE5 in 9 months (AUTOMATON WEST)](https://automaton-media.com/en/news/20240214-27192/)
