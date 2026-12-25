# Paukščių stebėjimo anketa – phone app

**Note:** whole-family ticks no longer exist. Teams' own entries are genera ("Pridėti gentį"), not new species; older mentions of families below no longer apply.

Offline web app (PWA). Teams open the link once with internet, tap **Install / Add to Home screen**, and from then on it works with no signal.

## Publish on GitHub Pages (free)

1. On github.com click **New repository**. Name it e.g. `pauksciu-anketa` (plain letters, numbers and dashes, no Lithuanian letters). Set it to **Public** (Pages on private repos needs a paid plan). Create it.
2. Click **uploading an existing file** and drag in **everything inside the `team_app` folder** (the files `index.html`, `app.js`, `styles.css`, `zip.js`, `map.js`, `sw.js`, `manifest.webmanifest` and the folders `data`, `fonts`, `icons`). Do not upload the folder itself, the files must be at the top level. Commit.
3. Repository **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch `main`, folder `/ (root)`, **Save**.
4. After about a minute the page shows the link: `https://<your-username>.github.io/<repository-name>/`.
5. Open it on a phone, wait a few seconds, then **⋮ → Install app / Add to Home screen**.

## Updating the app later

Replace the changed files in the repository (Add file → Upload files → overwrite). **Also change the version in `sw.js`** (`const CACHE = 'birds-v2'` → `'birds-v3'`), otherwise phones keep showing the old copy. Phones get the new version the second time they open the app with internet.

## Before the event – check on a real phone

1. Open the link, install the app.
2. Switch on airplane mode, open the app from the home screen: the list loads.
3. Tick a few birds, close the app completely, reopen: ticks are still there.
4. Tikrinti sąrašą → enter a team name → **Atsisiųsti** saves the ZIP (folder with the .json and .txt) to Downloads. Teams then send that file themselves (WhatsApp, e-mail, USB).

The line above the list shows **✓ Paruošta darbui be interneto** once everything is saved for offline use; teams should wait for it before leaving. On iPhone, add the app to the home screen first and tick only there (Safari keeps a separate list).

If no file appears after **Atsisiųsti**, **Kopijuoti duomenis** copies the same data as text; the organiser pastes it on the Duomenys page.

After **Atsisiųsti** the panel shows when the file was last downloaded and reminds teams to send it to the organiser (it warns if the list changed afterwards). The button changes to **Grįžti prie sąrašo** in this view. An unticked bird shows **Atšaukti** inside its own row (30 s in the list, until closing in the checking view); tapping the row again brings back its original time and place. If a search finds nothing, a button offers to add the typed name as the team's own species.

In **Tikrinti sąrašą** teams can also type in their own species ("Pridėti gentį"). They are marked "Gentis", count toward the total, and are saved in the exported `.json` under `custom` (ids U1, U2, …) and in the `.txt` under "PRIDĖTOS GENTYS".

**Locations:** every ticked bird, family and own species has a pin next to the tick (orange "?" = not marked, green = marked). It opens an offline map (`data/map.json`, © OpenStreetMap contributors) of the competition area; teams tap the spot and press **Naudoti šią vietą**. If a place was marked before, **Ta pati vieta** reuses it with one tap. **Be vietos: N** in **Tikrinti sąrašą** shows only the birds without a place. **Rasti mane** uses the phone's GPS (needs the https address). Spots outside the area only give a warning. The export holds LKS-94 coordinates (X = north, Y = east); **Atsisiųsti** warns if some are missing. The map is rebuilt with `scripts/make_map.py`.

Tick data lives in the browser on that phone. Clearing browser/site data erases it, so ask teams not to do that and to use **Atsisiųsti** as a backup during the day.
