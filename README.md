# Workout Slayer (Prototype)

Workout Slayer is a laptop-first, webcam-controlled mini game. Do squats or bicep curls with decent form to fire attacks and keep monsters away from your hero.

Everything runs client-side with free, browser-based tech:
- Phaser 3 (game)
- MediaPipe Pose (movement detection)
- camera_utils + drawing_utils (webcam + skeleton overlay)

## How to run

1. Open `index.html` directly in Chrome on a laptop.
2. Click **Start**.
3. Allow camera permissions.
4. Stand tall for ~1 second to calibrate.
5. Start squatting or curling to attack.

No backend, build step, or server is required.

## Tips for best tracking

- Use bright, even lighting.
- Place your laptop so your full body is visible.
- Stand side-on (profile view) if possible.
- Wear clothes that contrast with the background.
- Keep hips, knees, shoulders, elbows, and ankles in the frame.

## Movement detection (squats + curls)

The app uses MediaPipe Pose landmarks:
- Legs: hip 23/24, knee 25/26, ankle 27/28
- Arms: shoulder 11/12, elbow 13/14, wrist 15/16

Angles are computed at the joint using the two surrounding landmarks.

Squat rules:
- **Down** when both knee angles are < 110°.
- **Up** when both knee angles are > 160°.
- A rep counts only on a **Down → Up** transition.
- The down position must be held for at least **200ms**.
- Reps have a **500ms cooldown**.

Form gating for squats:
- If left/right knee angles differ by more than **20°** while down, the form message shows **Uneven squat** and the rep is not counted.
- On Start, the app captures a **baseline standing hip Y** for 1 second.
- If hips do not move down far enough compared to baseline, the form message shows **Go deeper** and the rep is not counted.

Bicep curl rules (simple):
- **Up** when both elbow angles are < 65°.
- **Down** when both elbow angles are > 150°.
- A curl rep counts on **Up → Down** with a brief up hold (~150ms).
- If elbow angles differ too much during the curl up, it shows **Uneven curl** and will not count.

## Game mechanics

- Hero HP starts at 100.
- Monsters spawn on the right and walk left.
- Each valid rep fires a projectile that deals 25 damage.
- Streak bonus: reps within 3 seconds add +5 damage per streak step, capped at +25.
- Difficulty ramps over ~2 minutes (spawn rate increases, monster HP and speed rise).
- If a monster reaches the hero, the hero takes damage. At 0 HP, it is game over.

## Files

- `index.html`: layout, CDN scripts, and root DOM.
- `styles.css`: dark theme, neon UI, split layout.
- `app.js`: Phaser gameplay + MediaPipe movement detection + UI wiring.

## Notes

If the camera fails, the UI shows a friendly error overlay with what to try next (permissions, lighting, positioning).