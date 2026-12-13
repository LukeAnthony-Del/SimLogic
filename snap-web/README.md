# Snapchat Web (phone launcher)

Installable launcher for [Snapchat Web](https://www.snapchat.com/web/), aimed at phones.

Snapchat Web **blocks normal phone browsers** and shows “use a computer.” The fix is your browser’s **Desktop site** mode (desktop user-agent). This app cannot flip that setting for you — browsers don’t allow it — but it walks you through it once, then opens Snapchat so you can sign in and stay signed in.

## Live site

https://lukeanthony-del.github.io/SimLogic/snap-web/

## Phone setup (Android Chrome)

1. Open / install this app.
2. Tap **Open Snapchat Web**.
3. Chrome menu **⋮** → enable **Desktop site** → reload.
4. Sign in on Snapchat’s site.
5. Return here and tick **I’ve turned on Desktop site** (optional, for auto-open).

## iPhone (Safari)

1. Open Snapchat Web from this app.
2. Tap **aA** in the address bar → **Request Desktop Website**.
3. Sign in.

## Computer

Optionally opens Snapchat in a 390×844 phone-sized window.

## Run locally

```bash
cd snap-web
npm install
npm run icons
npm start   # http://127.0.0.1:5055
```

Unofficial personal launcher. It never asks for your Snapchat password.
