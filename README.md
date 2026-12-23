# RideLab

A solo indoor cycling app for iPad and iPhone. It drives a Wahoo KICKR CORE, shifts with a Zwift Click v2, reads any Bluetooth heart rate strap, and puts most of its effort into analysis.

- **Ride** five generated 3D routes with 24 virtual gears, or let a workout set the resistance. Two are Italian: evening light over Tuscan vineyards and hilltop villages, and an easy valley under the Dolomites.
- **Play Getaway**, a game where the cops chase you at a pace set from your own FTP. Steer for coins, take hard roads for double points and buy faster bikes.
- **Play City Escape**, a gang on motorbikes after you through a rainy night city, where you choose the way at every junction.
- **Train** with 23 built-in workouts sorted by kind, from recovery to sprints, a ramp test, a 20-minute test, your own workouts and Zwift `.zwo` files.
- **Analyse** every ride: load, intervals, zones, power curve, heart rate drift, W' balance, cadence and force, gear use. Trends cover fitness, fatigue, form, critical power and how much power you keep when tired.
- **Import** your history from Strava, Garmin and Zwift. Rides that appear in more than one are kept once.

Everything stays on your device. There is no account and no server.

> **Not yet tried on real hardware.** The app is tested with simulated devices. Trainer feel, the Click, and frame rate on an iPad still need checking with the list below.

## Install on your iPad or iPhone

You need a Mac with [Node.js 24 or newer](https://nodejs.org) and Xcode, which is free. Open Xcode once and let it install iOS support.

| Your Mac | Which Xcode |
| --- | --- |
| Apple chip, macOS 26.6 or newer | The current one from the App Store |
| Intel, or macOS 15.6 to 26.5 | [Xcode 26.3](https://developer.apple.com/download/all/?q=Xcode%2026.3) from Apple's developer site. Sign in with your normal Apple ID; no paid membership needed |

Xcode 26.3 is older than iPadOS 27 and iOS 27, and people report trouble running apps on those from it. If you have an iPad or iPhone on 27 and a Mac that cannot run the current Xcode, use the next section instead.

### Without Xcode

GitHub builds the app each time the code changes. It is not signed, so you need a tool that signs it with your Apple ID and installs it. [Sideloadly](https://sideloadly.io) does this on Intel Macs. It is made by someone else, and you type your Apple ID into it, so you may prefer to use a second, free Apple ID.

1. Sign in to GitHub and open the newest run on the [Actions page](https://github.com/watrice7/ridelab/actions). Under **Artifacts**, download **RideLab-ipad-app** and unzip it to get `RideLab.ipa`. The file is there once the **ios (macos-15-intel)** job has a green tick.
2. Connect the iPad by USB, unlock it and tap **Trust**.
3. In Sideloadly, choose the iPad, drop in `RideLab.ipa`, enter the Apple ID and press **Start**.
4. On the iPad, do steps 5 and 6 below.

Repeat steps 2 and 3 every 7 days, with the same Apple ID, without deleting the app.

### With Xcode

1. Download the code and open it in Xcode. In Terminal, in the folder you want to keep it in:

   ```bash
   git clone https://github.com/watrice7/ridelab ridelab
   ```
   ```bash
   cd ridelab
   ```
   ```bash
   npm install
   ```
   ```bash
   npm run ios
   ```
2. In Xcode, choose **Settings, Accounts** and add your Apple ID.
3. Click **App** at the top of the left sidebar, choose the **App** target, then **Signing & Capabilities**. Tick **Automatically manage signing** and choose your name under **Team**. If Xcode says the bundle identifier is taken, change `app.ridelab.trainer` to something of your own, and keep using that one.
4. Connect the iPad by USB, unlock it and tap **Trust**. Choose it at the top of the Xcode window and press the play button.
5. The first time, iPadOS asks for two permissions:
   - **Settings, Privacy & Security, Developer Mode**: turn it on and restart.
   - **Settings, General, VPN & Device Management**: tap your Apple ID and trust it.
6. Open RideLab and allow Bluetooth.

### Every seven days

Apps signed with a free Apple ID stop opening after 7 days. Connect the iPad and press play in Xcode again. Your rides stay.

**Do not delete the app to fix a problem.** Deleting it deletes your rides. Save a backup first in **Settings, Backup**. Each ride is also saved as a FIT file in the Files app, under **On My iPad, RideLab, Rides** (added profiles get a folder each), but those go with the app too.

## Profiles

Tap your name at the top right of the Ride screen to add someone, switch, or change a name. Each profile has its own rides, weight, height, FTP, workouts, settings and garage, all saved on the device. There are no passwords. Paired devices are shared. A backup holds one profile, so make one for each.

Weight is in pounds, height and climbing in feet, distance in miles and speed in mph.

## First ride with real hardware

Close Zwift and the Wahoo app completely first; the trainer accepts one app at a time.

| Try | It should |
| --- | --- |
| Devices, Trainer, **Find**, while turning the pedals | Connect and show watts and cadence |
| Tap **100 W**, then **180 W** | Get harder, and feel the same at any cadence |
| Tap **Flat road**, then **6% hill** | Get clearly harder on the hill |
| Find the right Click puck, press **+** and **B** | Show each press on the Devices screen |
| Leave the Click alone for two minutes, then press **+** | Still respond |
| Free ride, shift through several gears | Feel each shift within about a second |
| A workout, then stop pedalling | Pause, and ease back in when you restart |
| Ride for 20 minutes | Stay smooth, without the iPad getting hot. If not, use **Settings, Save battery** |

If something is wrong, open **Devices, Bluetooth log** and tap **Share** straight afterwards. The log shows exactly what the trainer and Click sent.

### If the Click stops responding

Zwift locks the Click v2 to its own app, so it can go quiet elsewhere. Connect it in Zwift, use it for a few minutes, then close Zwift completely. People report that this lasts about a day. RideLab does not bypass the lock. The shift buttons on screen always work.

## The dashboard

It tells you one thing at a time: hold it there, add 40 W, back off 20 W, more power. The big countdown runs to the next change in a workout, with what comes next beside it. On a free ride it counts down to the top of the climb you are on, or to the next one.

- **Lights:** blue means under your target, green means on it, red means over.
- **Edges** glow orange on hard intervals and pulse red when you are going very hard, or when whoever is chasing you is close and you are riding slower than they are. The pulse is about once a second, and stays off if your device is set to reduce motion.
- **Two styles.** *Corsa* is a sports-car dial in watts with your target marked on it. *Diretta* looks like TV race graphics, with your last 90 seconds drawn against the target. Switch with the dial button at the top right while riding, or in Settings.

## Getaway

Choose **Getaway** on the Ride screen, then how long and how hard. After a warm-up, the cops come after you several times, with a recovery between chases and a cool-down at the end.

- **Cops** ride at a share of your FTP on the same hills as you. The screen shows their watts. Last until the timer ends or get 500 ft clear to escape. If they catch you, you lose the points in hand; stashed points are safe.
- **They adapt.** Each escape makes them a little faster, and each bust a little slower.
- **Hard roads** split off the main road and go over a hill. Be in the lane on that side when the road splits. Points count double until the bottom.
- **Sprint zones** pay for watts above your FTP.
- **Barriers** cost you some speed. One lane is always open.
- **Bikes** are only faster inside the game. Speed and distance from Getaway rides include that help; power, load and heart rate are real.

Afterwards the ride page compares you with the cops chase by chase, along with the usual analysis. Lower the difficulty if you have just come back to training, and stop if you feel unwell.

## City Escape

Choose **City Escape** on the Ride screen. A motorbike gang chases you instead of the cops. The chases, bikes and difficulty work as in Getaway, but there is no fixed route: you pick left, straight or right at every junction, and the trainer follows the hills you choose. The map is the same every ride, so you can learn it.

- **Choosing a turn.** The lane you are in at the junction is the way you go. Move with **Z** and **A** on the Click, or tap a street on the screen. The choice locks about 35 ft before the junction, and you start the next street in the middle lane.
- **Points depend on the street.** Flat main streets pay normal points. Climbs, ramps and the night market pay double, and the steepest climbs pay triple. The buttons and the map use the same colours.
- **Parcels.** Collect one at the orange light and take it to the blue one for 300 points, more on a harder street.
- **Hideouts.** During a chase, reach the green light with at least 115 ft between you and the gang and the chase is over.
- **Roadblocks** close one way out of a junction during a chase. Riding through one costs you 80 ft. There is always another way.
- **Trams.** Between chases, beat one to the junction for 150 points or more.
- **Traffic.** Taxis come towards you on the left. Dodging one late pays a little; hitting one costs speed.

Reflections in the wet road are switched off in battery saver, and by themselves if the device cannot keep up.

## Click buttons

| Button | Free ride | Getaway and City Escape | Workout |
| --- | --- | --- | --- |
| **+** | Harder gear | Harder gear | 2% harder |
| **B** or **–** | Easier gear | Easier gear | 2% easier |
| **Y** | Change camera | Change camera | 5% harder |
| **Z** | Pause | Move left | 5% easier |
| **A** | Lap | Move right | Press twice to skip a step |

Virtual gears work by changing the hill the trainer simulates, so on steep climbs the lightest and heaviest gears can reach the trainer's limit. The screen says when that happens.

## Import your history

- **Strava:** Settings, My Account, Download or Delete Your Account, **Request Your Archive**. Import the zip as it is.
- **Garmin:** request your data at garmin.com under Account, **Export Your Data**. Import the zip as it is.
- **Zwift:** download FIT files from your activities on zwift.com, or import the Strava archive if your Zwift rides are already there.

Single `.fit`, `.gpx` and `.tcx` files work too.

## Develop

```bash
npm run dev
```

Desktop Chrome works with real devices over Web Bluetooth. **Devices, Use pretend devices** works anywhere.

| Command | Does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run e2e` | Full rides in a browser with simulated devices |
| `SHOTS=folder npx playwright test shots` | Screenshots of every screen |
| `npm run dev`, then `/dev/city.html?i=5&j=3&dir=0&m=30` | Any spot in the city |
| `npm run ios` | Build, copy into the iOS project and open Xcode |

Code is split so each part can be tested alone: `src/ble` talks to devices, `src/engine` runs the ride, `src/game` holds the rules of both games, `src/world` draws it all, `src/analysis` is pure maths, `src/data` stores and imports, `src/ui` is the screens.

The repository is public. `.gitignore` blocks ride files, zips and backups; keep them out.

RideLab is not affiliated with Zwift, Wahoo, Garmin or Strava.
