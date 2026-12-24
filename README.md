# Memory box

A carved wooden box of family photos and videos. Click the box and the lock turns, the lid swings open and the pictures whirl out into a ring around it.

## What it does

- Opens with the lid's carving being sketched onto a blank page, which turns to wood before the view pulls back.
- The ring plays by itself (Auto) or waits for you (Scroll). Click a picture to see it up close.
- **Add photos** puts new photos and videos in the box, each in its own frame. Under an open picture you can write a caption.
- It can be added to a phone's home screen as an app, and opens without a connection once it has been opened before.

Photos, videos and captions added from the page are kept in that browser, on that device. They are not sent anywhere, so other people do not see them yet.

## Looking at it on your own computer

```bash
node tools/serve.mjs
```

Then open http://localhost:4178

## What is where

| File | What it is |
|---|---|
| `index.html` | The page, its colours and its small text |
| `box.js` | The box, the opening, clicks and scrolling |
| `gallery.js` | The ring of pictures, the close-up view and captions |
| `frames.js` | The five frame styles |
| `keep.js` | Keeping added photos and captions on the device |
| `memories.js` | The list of pictures that come with the box |
| `media/` | Those pictures and videos |
| `assets/` | The wood, carving and gold of the box, and the app icons |
| `sw.js`, `manifest.webmanifest` | What makes it installable as an app |
| `tools/` | Helper scripts used to prepare the pictures and the opening sketch |
