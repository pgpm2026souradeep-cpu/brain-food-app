# Putting Brain Food on the internet (so your phone can reach it anytime)

This app now needs to live somewhere that's always on, not just your PC,
for your phone to reach it without your PC being powered on. The steps
below use **Render** — it has a genuinely free tier and connects straight
to a GitHub repo, no credit card.

## 1. Push this folder to GitHub

If you don't already have a GitHub account, create one at github.com (free,
2 minutes) — I can't do this step for you since it requires your own email
and password.

Then, on github.com, click **New repository** → name it `brain-food-app` →
keep it **Private** (recommended, since this is your personal app) → **Create**.

GitHub will show you a remote URL like `https://github.com/<you>/brain-food-app.git`.
Back in this project folder, run:

```bash
git remote add origin https://github.com/<you>/brain-food-app.git
git branch -M main
git push -u origin main
```

(Your terminal will prompt you to sign in to GitHub the first time.)

## 2. Create a Render account and deploy

1. Go to **render.com** → **Get Started** → sign up with your GitHub account
   (one click, no separate password to create).
2. Click **New** → **Web Service** → pick the `brain-food-app` repo.
3. Settings:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
4. Under **Environment Variables**, add:
   - `APP_PASSWORD` = a password you choose (this protects the app, since
     anyone with the URL could otherwise open it — Render URLs aren't secret)
5. Click **Create Web Service**. First deploy takes 1–2 minutes.

You'll get a URL like `https://brain-food-app-xxxx.onrender.com`.

## 3. One thing about the free tier

Render's free web services fall asleep after ~15 minutes of no visits, and
take 20–50 seconds to wake up on the next request. That means the first
open of the day might feel slow — totally normal, not broken. (If this
bothers you later, Render's cheapest paid tier, ~$7/month, keeps it always
warm — not necessary to start with.)

## 4. Open it on your phone

1. Visit the Render URL in your phone's browser.
2. It'll ask for a username (type anything) and the `APP_PASSWORD` you set.
3. Use your browser's **"Add to Home Screen"** (Safari: Share → Add to Home
   Screen; Chrome Android: menu → Add to Home screen / Install app).
4. It now opens from your home screen like an app, without browser chrome.

Do the same on your PC (Chrome/Edge's install button) and tablet. All of
them read and write the same checklist, since it's now synced through the
server instead of stored per-device.

## Updating the app later

Whenever Claude (or you) change the code locally:

```bash
git add -A
git commit -m "describe the change"
git push
```

Render redeploys automatically within a minute or two of every push.
