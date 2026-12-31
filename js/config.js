/* ═══════════════ Solstice Links — editable settings ═══════════════
   All tunable values for the game live here so you can change speeds,
   sizes, colors, paths, and difficulty in one place. Each setting lists
   its unit (when it has one) and a sensible range to try. */
(function () {
  'use strict';

  /* ───────────── Game info & paths ───────────── */
  const GAME_INFO = {
    // Title shown in error messages and labels
    TITLE: 'Solstice Links',
    // Browser localStorage key for the player's best round score
    BEST_SCORE_STORAGE_KEY: 'solstice-links-best-v1',
    // Browser localStorage key for the number of completed rounds
    ROUNDS_STORAGE_KEY: 'solstice-links-rounds-v1',
    // Folder containing static PNG textures relative to index.html
    TEXTURE_FOLDER_PATH: 'assets/textures/',
    // Static texture filenames inside TEXTURE_FOLDER_PATH
    TEXTURE_FILES: {
      softDot: 'soft-dot.png',
      flag: 'flag-solstice.png',
      signPanel: 'sign-panel.png',
      turfNormal: 'turf-normal.png',
      grassTuft: 'grass-tuft.png'
    },
    // Import settings for each static texture
    TEXTURE_OPTIONS: {
      softDot: { srgb: true, anisotropy: 1 },
      flag: { srgb: true, anisotropy: 4 },
      signPanel: { srgb: true, anisotropy: 8 },
      turfNormal: { srgb: false, anisotropy: 4, repeat: [32, 64] },
      grassTuft: { srgb: true, anisotropy: 4 }
    }
  };

  /* ───────────── Course layout & world bounds ───────────── */
  const COURSE_SETTINGS = {
    // Total yardage summed across all 9 generated holes (yards, range: 2800–4000)
    TOTAL_YARDS: 3381,
    // Number of holes per round (fixed to 9 for the scorecard)
    HOLE_COUNT: 9,
    // 0-based index of the signature island par 3 hole (range: 0–8)
    ISLAND_HOLE_INDEX: 2,
    // Height of the ocean surface relative to terrain origin (yards, range: -3.0–0.0)
    SEA_LEVEL_YARDS: -1.4,
    // Lateral terrain bounds in yards (left/right from centerline)
    WORLD_MIN_X_YARDS: -106,
    WORLD_MAX_X_YARDS: 106,
    // Distance behind the tee included in the terrain mesh (yards)
    WORLD_MIN_T_YARDS: -50,
    // Extra terrain past the pin at the back of each hole (yards, range: 50–100)
    TERRAIN_BACK_PADDING_YARDS: 72,
    // Sun light direction vector (normalized later when building the scene)
    SUN_DIRECTION: { x: -0.55, y: 0.28, z: -0.78 },
    // Moon direction. Kept high so its glow stays in the sky and off the sea line.
    MOON_DIRECTION: { x: 0.34, y: 0.84, z: -0.42 },
    // How wide the moon's glow is (range: 0.3–1.6)
    MOON_BLOOM_STRENGTH: 0.9,
    // Night sky color at the horizon (hex). A little lighter than the night sea so the sea edge stays visible.
    NIGHT_SKY_COLOR_HEX: 0x1a2b45,
    // Night ocean color toward the horizon (hex). Kept darker than the night sky horizon so the horizon reads.
    NIGHT_SEA_COLOR_HEX: 0x071322,
    // Night fog color. Kept lighter than the night sky so distance fog does not go black.
    NIGHT_FOG_COLOR_HEX: 0x16233a,
    // Slightly darker color overhead. Still dark — this is not a bright gradient (hex)
    NIGHT_ZENITH_COLOR_HEX: 0x050a16,
    // How strongly night clouds show against the night sky (0 = hidden, 0.72 = daytime strength, range 0–0.72)
    NIGHT_CLOUD_OPACITY: 0.46,
    // Moonlight key light. It keeps casting shadows after the sun is gone (hex, intensity range: 0.5–2.2)
    MOON_LIGHT_COLOR_HEX: 0xc5d4ff,
    MOON_LIGHT_INTENSITY: 1.35,
    // Light left inside shadows so moonlight shadows stay pale instead of black (range: 0.2–0.8)
    MOON_SHADOW_FILL: 0.46,
    // How soft moonlight shadows are. Higher is blurrier (pixels of shadow blur, range: 1–6)
    MOON_SHADOW_RADIUS: 3.2,
    // Horizon and distance fog color (hex)
    FOG_COLOR_HEX: 0xefd8bc,
    // Generated wind speed range (mph, range: 0–20)
    MIN_WIND_SPEED_MPH: 3,
    MAX_WIND_SPEED_MPH: 8,
    // Random per-round variation applied to each hole's base wind
    WIND_SPEED_JITTER_MPH: 1.7,
    WIND_DIRECTION_JITTER_DEGREES: 24,
    // Distance from centerline before a ball counts as out of bounds (yards)
    OUT_OF_BOUNDS_X_YARDS: 102,
    OUT_OF_BOUNDS_BEHIND_TEE_YARDS: -44,
    OUT_OF_BOUNDS_PAST_GREEN_YARDS: 70,
    // Slightly tighter bounds used by the shot preview arc (yards)
    PREVIEW_BOUNDS_X_YARDS: 98,
    PREVIEW_BOUNDS_BEHIND_TEE_YARDS: -38,
    PREVIEW_BOUNDS_PAST_GREEN_YARDS: 66
  };

  /* ───────────── Golf clubs ───────────── */
  // speed: launch speed in yards/s, loft: launch angle in degrees,
  // carry/total: approximate reference yardages shown in the HUD.
  const CLUBS = [
    { id: 'driver', name: 'Driver',     short: 'DR', speed: 88,   loft: 12, carry: 230, total: 262, lie: 'Tee or fairway' },
    { id: 'wood',   name: '5-Wood',     short: '5W', speed: 70,   loft: 16, carry: 196, total: 223, lie: 'Fairway or rough' },
    { id: 'iron',   name: '7-Iron',     short: '7I', speed: 50,   loft: 24, carry: 148, total: 167, lie: 'Approach clubs' },
    { id: 'wedge',  name: 'Sand Wedge', short: 'SW', speed: 36.5, loft: 34, carry: 103, total: 115, lie: 'Greens & bunkers' },
    { id: 'putter', name: 'Putter',     short: 'PT', speed: 12.5, loft: 0,  carry: 0,   total: 43,  lie: 'On the green' }
  ];

  /* ───────────── Ball & shot physics ───────────── */
  const PHYSICS_SETTINGS = {
    // Visual and collision radius of the golf ball (yards, range: 0.08–0.3)
    BALL_RADIUS_YARDS: 0.10,
    // Downward acceleration (yards/s², range: 8–14)
    GRAVITY_YARDS_PER_SEC_SQ: 10.73,
    // Air drag multiplier proportional to speed (range: 0.0005–0.004)
    AIR_DRAG_FACTOR: 0.0015,
    // How strongly wind pushes the ball in flight (range: 0.04–0.2)
    WIND_ACCELERATION_FACTOR: 0.105,
    // How strongly wind curves the ball sideways in flight (slice/hook, range: 0–0.5)
    WIND_CURVE_FACTOR: 0.12,
    // Fixed physics step size for stable trajectories (seconds, range: 1/240–1/60)
    PHYSICS_STEP_SECONDS: 1 / 120,
    // Max physics steps run per frame to avoid spiral-of-death on slow frames
    MAX_PHYSICS_STEPS_PER_FRAME: 14,
    // Power meter fill speed (percent per second, range: 60–200)
    POWER_FILL_RATE_PCT_PER_SEC: 128,
    // Minimum power percentage to count as a Pure strike (percent, range: 80–97)
    PURE_WINDOW_MIN_PERCENT: 91,
    // Minimum power percentage required to launch a shot (under this cancels)
    MIN_SHOT_POWER_PERCENT: 5,
    // Maximum left/right aim angle away from the pin line (radians, range: 0.3–1.2)
    MAX_AIM_OFFSET_RADIANS: 0.62,
    // Keyboard aim turn speed while aiming and charging (radians/second)
    AIM_KEY_TURN_RATE_RAD_PER_SEC: 0.62,
    AIM_KEY_TURN_RATE_CHARGING_RAD_PER_SEC: 0.4,
    // Mouse horizontal sensitivity while aiming (radians per pixel)
    AIM_POINTER_SENSITIVITY_RAD_PER_PX: 0.0021,
    // Max vertical speed after landing before the ball switches to rolling
    ROLL_TRANSITION_SPEED_YARDS_PER_SEC: 0.85,
    // Ground speed below which the ball is treated as stopped
    STOP_SPEED_YARDS_PER_SEC: 0.15,
    // Safety cutoff so a runaway rolling shot always finishes (seconds)
    MAX_SHOT_DURATION_SECONDS: 15.5,
    // Cooldown after hitting a tree before another tree hit can trigger (seconds)
    TREE_HIT_COOLDOWN_SECONDS: 0.5,
    // Flagpole collision: horizontal radius, lower no-collision clearance above the cup, and top height (yards)
    FLAGPOLE_RADIUS_YARDS: 0.14,
    FLAGPOLE_COLLISION_MIN_HEIGHT_YARDS: 0.9,
    // Visible flagpole height above the green (yards, range: 2.5–4.5)
    FLAGPOLE_HEIGHT_YARDS: 3.4,
    // Flagpole shaft thickness: bottom diameter in yards (range: 0.04–0.20); the top tapers to 80% of this
    FLAGPOLE_THICKNESS_YARDS: 0.075,
    // Real 3D cup dimensions (yards) — the opening radius is variable and still wider than the ball
    CUP_RADIUS_YARDS: 0.26,
    // Cup depth (yards, range: 0.35–0.7). Kept fairly shallow so the bottom stays visible from above.
    CUP_DEPTH_YARDS: 0.5,
    // Cup capture radii (yards) and maximum capture speeds (yards/s)
    CUP_CAPTURE_RADIUS_YARDS: 0.26,
    CUP_CAPTURE_MAX_SPEED: 6.4,
    CUP_DEAD_CENTER_RADIUS_YARDS: 0.17,
    CUP_DEAD_CENTER_MAX_SPEED: 10.5,
    // Surface response: roll friction, bounce restitution, tangential retention, launch multiplier
    SURFACES: {
      tee:     { roll: 0.42, rest: 0.24, tan: 0.54, label: 'Tee',     fw: 1.0 },
      fairway: { roll: 0.42, rest: 0.24, tan: 0.54, label: 'Fairway', fw: 1.0 },
      green:   { roll: 0.17, rest: 0.24, tan: 0.38, label: 'Green',   fw: 1.0 },
      rough:   { roll: 0.78, rest: 0.15, tan: 0.38, label: 'Rough',   fw: 0.94 },
      sand:    { roll: 1.10, rest: 0.02, tan: 0.14, label: 'Bunker',  fw: 0.80 },
      water:   { roll: 1.0,  rest: 0.0,  tan: 0.0,  label: 'Water',   fw: 1.0 }
    }
  };

  /* ───────────── Camera & controls ───────────── */
  const CAMERA_SETTINGS = {
    // Base perspective field of view (degrees, range: 40–70)
    DEFAULT_FOV_DEGREES: 55,
    PUTTER_FOV_DEGREES: 49,
    AIM_FOV_DEGREES: 55.5,
    FLIGHT_FOV_DEGREES: 58,
    ROLLING_FOV_DEGREES: 51,
    // Aim camera scroll zoom multiplier bounds (range: 0.4–2.5)
    AIM_ZOOM_MIN: 0.55,
    AIM_ZOOM_MAX: 1.85,
    // Scroll sensitivity for zooming the aiming camera
    AIM_ZOOM_RATE: 0.0016,
    // In-flight orbit drag sensitivity (radians per pixel)
    ORBIT_SENSITIVITY_X: 0.0062,
    ORBIT_SENSITIVITY_Y: 0.0046,
    // Vertical orbit pitch limits (radians)
    ORBIT_PITCH_MIN_RADIANS: -0.32,
    ORBIT_PITCH_MAX_RADIANS: 0.6,
    // Height above the ball that the in-flight camera looks at (yards, range: 0–12)
    BALL_LOOK_HEIGHT_YARDS: 4,
    // Keyboard orbit speed during ball flight (radians/second)
    ORBIT_KEY_RATE_RAD_PER_SEC: 1.7,
    // Directional shadow map size in pixels (power of 2, range: 1024–4096)
    SHADOW_MAP_SIZE_PX: 2048,
    // Max device pixel ratio for WebGL rendering (range: 1–3)
    MAX_DEVICE_PIXEL_RATIO: 2
  };

  /* ───────────── Timing & visual effects ───────────── */
  const TIMING_AND_FX_SETTINGS = {
    // Hole flyover intro camera duration (seconds, range: 0.8–3.0)
    HOLE_INTRO_DURATION_SECONDS: 1.65,
    // How long the hole title banner stays visible (milliseconds)
    HOLE_INTRO_BANNER_MS: 3000,
    // Default toast message duration (milliseconds)
    DEFAULT_TOAST_MS: 2200,
    // Delay before returning to the last safe spot after a water/OB penalty (seconds)
    PENALTY_HOLD_SECONDS: 1.15,
    // Delay before opening the hole-complete modal after holing out (seconds)
    HOLED_MODAL_DELAY_SECONDS: 2.35,
    // Black fade timing when returning to the title screen (milliseconds)
    TITLE_EXIT_SWAP_MS: 380,
    TITLE_EXIT_FADE_LIFT_MS: 600,
    // Black fade timing for going from the title screen into a level (milliseconds)
    TITLE_TO_LEVEL_FADE_OUT_MS: 420,
    TITLE_TO_LEVEL_FADE_IN_MS: 420,
    // Max time to wait for webfonts before booting anyway (milliseconds)
    FONT_LOAD_TIMEOUT_MS: 1300,
    // Default landing fade-to-black transition durations (seconds)
    TRANSITION_PRE_HOLD_SECONDS: 0.55,
    TRANSITION_FADE_OUT_SECONDS: 0.42,
    TRANSITION_FADE_IN_SECONDS: 0.5,
    // Max dots kept in the ball flight trail
    BALL_TRAIL_MAX_POINTS: 96,
    // Seconds between trail point samples while the ball moves
    BALL_TRAIL_SAMPLE_INTERVAL_SECONDS: 0.035,
    // Width of the solid trail ribbon behind the ball (yards, range: 0.06–0.4)
    BALL_TRAIL_WIDTH_YARDS: 0.16,
    // Bubble of light confetti pieces when the ball drops in the cup (range: 40–110)
    CONFETTI_COUNT: 76,
    // How long confetti pieces stay in the air (seconds, range: 1.5–4.5)
    CONFETTI_LIFE_SECONDS: 2.9,
    // Size of each confetti piece (yards, range: 0.08–0.24)
    CONFETTI_SIZE_YARDS: 0.14,
    // Soft pastel confetti colors (hex numbers)
    CONFETTI_COLORS_HEX: [0xfff1b5, 0xffc9d6, 0xbfe6ff, 0xcff5c2, 0xe0c8ff, 0xffd8a8, 0xffffff],
    // Max active particles for splashes, divots, and celebrations
    PARTICLE_MAX_COUNT: 240,
    // Number of floating wind motes around the golfer
    WIND_MOTE_COUNT: 34
  };

  /* ───────────── Minimap & fullscreen map ───────────── */
  const MAP_SETTINGS = {
    // Logical minimap canvas dimensions (pixels)
    WIDTH_PX: 360,
    HEIGHT_PX: 440,
    // Oversampling factor so the fullscreen map stays sharp when zoomed (range: 1–4)
    RESOLUTION_SCALE: 3,
    // Maximum zoom multiplier relative to fit-to-screen in the fullscreen map
    FULLSCREEN_MAX_ZOOM_MULTIPLIER: 7
  };

  /* ───────────── Procedural audio ───────────── */
  const AUDIO_SETTINGS = {
    // Gain levels (0.0 = silent, 1.0 = full)
    MASTER_VOLUME: 0.85,
    SFX_VOLUME: 0.95,
    AMBIENT_VOLUME: 0.8,
    PAD_VOLUME: 0.62,
    // Ambient surf and breeze filter/gain levels
    SURF_GAIN: 0.075,
    SURF_FILTER_HZ: 520,
    WIND_GAIN: 0.02,
    WIND_FILTER_HZ: 760,
    PAD_FILTER_HZ: 980,
    // Chord progression playback timing (seconds)
    CHORD_DURATION_SECONDS: 5.0,
    CHORD_INTERVAL_SECONDS: 4.9,
    INITIAL_CHORD_DELAY_SECONDS: 0.6,
    // Ambient bird chirp interval range (seconds)
    FIRST_BIRD_DELAY_SECONDS: 4.5,
    BIRD_INTERVAL_MIN_SECONDS: 5.5,
    BIRD_INTERVAL_RANDOM_SECONDS: 7.0,
    // Ambient pad chords (frequencies in Hz)
    CHORDS_HZ: [
      [130.81, 196.00, 246.94, 329.63, 392.00], // Cmaj9
      [110.00, 164.81, 196.00, 246.94, 329.63], // Am9
      [87.31, 130.81, 164.81, 220.00, 329.63],  // Fmaj7
      [98.00, 146.83, 196.00, 246.94, 369.99]   // G6/9
    ]
  };

  /* ───────────── Flower fields ───────────── */
  const FLOWER_FIELD_SETTINGS = {
    // Chance (0.0–1.0) that a randomly generated non-island hole gets a flower field
    SPAWN_CHANCE: 0.42,
    // Horizontal and down-hole radius range of the meadow ellipse (yards)
    MIN_RADIUS_X_YARDS: 11,
    MAX_RADIUS_X_YARDS: 19,
    MIN_RADIUS_T_YARDS: 13,
    MAX_RADIUS_T_YARDS: 24,
    // Number of 3D blossoms scattered inside the flower field (range: 60–320)
    MIN_BLOSSOM_COUNT: 140,
    MAX_BLOSSOM_COUNT: 260,
    // Minimum distance from the fairway edge to the field center (yards)
    FAIRWAY_EDGE_GAP_YARDS: 6,
    // Minimalist flat colors for flower fields (hex strings and Three.js hex numbers)
    MEADOW_BASE_COLOR: '#6f964e',
    BLOSSOM_COLORS_HEX: [0xfff2dc, 0xffd36e, 0xf29d96, 0xf2b5d0, 0xbfd8f5],
    BLOSSOM_COLORS_CSS: ['#fff2dc', '#ffd36e', '#f29d96', '#f2b5d0', '#bfd8f5']
  };

  /* ───────────── Minimalist solid-color terrain & map palette ───────────── */
  const SOLID_COLOR_PALETTE = {
    OCEAN: '#2a6d80',
    ROUGH: '#5f8548',
    FAIRWAY_FRINGE: '#739a50',
    FAIRWAY: '#8fb45a',
    GREEN_FRINGE: '#80a64f',
    GREEN_COLLAR: '#90b45c',
    GREEN: '#b6d272',
    TEE_FRINGE: '#799f4f',
    TEE: '#99bc62',
    BUNKER_RIM: '#d6c39a',
    BUNKER_SAND: '#eedcb4',
    WATER_BANK: '#6f8558',
    WATER_SURFACE: '#358899',
    CART_PATH_EDGE: '#b8a98a',
    CART_PATH: '#d7c8a8',
    TREE_DOT: '#2f5f3c',
    FLOWER_FIELD_GROUND: '#6f964e'
  };

  /* ───────────── 3D models & ambient environment detail ───────────── */
  const ENVIRONMENT_DETAIL_SETTINGS = {
    // Sandpit (bunker) depth multiplier and lip ridge height (yards)
    BUNKER_DEPTH_MULTIPLIER: 2.35,
    BUNKER_MIN_DEPTH_YARDS: 0.95,
    BUNKER_LIP_HEIGHT_YARDS: 0.28,
    // Grass density multiplier applied to each hole's tuft count (range: 1.0–4.0)
    GRASS_DENSITY_MULTIPLIER: 2.4,
    // 2D grass cards per tuft (crossed flat PNG planes, range: 1–3)
    GRASS_CARDS_PER_TUFT: 2,
    // Width and height of each flat grass card (yards, range: 0.8–2.2)
    GRASS_CARD_WIDTH_YARDS: 1.35,
    GRASS_CARD_HEIGHT_YARDS: 1.05,
    // Per-tuft brightness variation around the ground color sampled underneath it (range: 0.85–1.15)
    GRASS_SHADE_VARIATION_MIN: 0.93,
    GRASS_SHADE_VARIATION_MAX: 1.07,
    // Small extra tufts placed around the edge of each big tuft (count range: 0–4 each)
    GRASS_SMALL_TUFTS_MIN: 1,
    GRASS_SMALL_TUFTS_MAX: 3,
    // Size of each small edge tuft relative to its big tuft (range: 0.2–0.8)
    GRASS_SMALL_TUFT_SCALE_MIN: 0.30,
    GRASS_SMALL_TUFT_SCALE_MAX: 0.55,
    // Distance of small edge tufts from the big tuft centre as a fraction of its card width (range: 0.2–0.9)
    GRASS_SMALL_TUFT_EDGE_DISTANCE: 0.5,
    // How far grass tips lean in the wind at full wind speed (yards, range: 0–0.45)
    GRASS_SWAY_DISTANCE_YARDS: 0.24,
    // How fast the wind wave rolls across the grass (radians/second, range: 1–8)
    GRASS_SWAY_SPEED: 3.2,
    // How tightly packed the travelling wind waves are (radians per yard, range: 0.1–2.0)
    GRASS_SWAY_WAVE_FREQUENCY: 0.55,
    // Extra per-tuft flutter on top of the rolling wave, as a fraction of the sway (range: 0–1)
    GRASS_SWAY_GUST_AMOUNT: 0.35,
    // Wind speed (mph) at which grass reaches the full sway distance (range: 4–16)
    GRASS_SWAY_FULL_WIND_MPH: 9,
    // Flag cloth colors; each hole picks one of these at random (hex numbers)
    FLAG_COLORS_HEX: [0xef7f5d, 0xf0b64a, 0x4f9d69, 0x3f86c6, 0x8a6fc7, 0xd95f8a, 0x2f9e9a, 0xe8604c],
    // Flag cloth width and height (yards, range: 0.6–1.8 wide, 0.3–0.9 tall)
    FLAG_WIDTH_YARDS: 1.18,
    FLAG_HEIGHT_YARDS: 0.62,
    // Gap between the top of the pole and the top edge of the flag (yards, range: 0–0.3)
    FLAG_TOP_GAP_YARDS: 0.06,
    // Very light tree sway angle at gentle wind (radians, range: 0–0.05)
    TREE_SWAY_RADIANS: 0.016,
    // Tree sway bob speed (radians per second, range: 0.4–2.0)
    TREE_SWAY_SPEED: 0.95,
    // Ambient bird count (gulls + higher soaring birds)
    GULL_COUNT: 9,
    SOARING_BIRD_COUNT: 5,
    // Ambient insects drifting over flower fields and rough
    INSECT_COUNT: 42,
    // Night-time fireflies that fade in as birds and day insects fade out (range: 20–100)
    FIREFLY_COUNT: 46,
    // Firefly glow point size in yards (range: 0.25–0.7)
    FIREFLY_SIZE_YARDS: 0.55,
    // Warm light colors for fireflies (hex numbers)
    FIREFLY_COLORS_HEX: [0xfff3a0, 0xe8ff9a, 0xd6ffae, 0xffe27a]
  };

  /* ───────────── Generated hole names ───────────── */
  const HOLE_NAME_POOLS = {
    island: ['The Island'],
    par3: ['Postcard', 'Sea Thistle', 'Amber Hollow', 'Sandpiper', 'Rookery', 'Breakwater', 'Golden Hour', 'Gull Light', 'Salt Lick', 'Little Anvil', 'Fern Gully', 'Three Pebbles'],
    dogleg: ['Osprey Reach', 'Cypress Bend', "Widow's Knee", 'Pelican Hook', "Smuggler's Elbow", "Heron's Crook", "Traitor's Turn", 'Lighthouse Run', 'Heather Brae', 'Cormorant Crook', 'Dune Shadow', 'Gullwing'],
    sBend: ['Sundown Switch', 'The Horseshoe', "Marlin's Arc", 'Saltmarsh Turn', 'Driftwood', 'Kestrel Ridge', 'Double Back', 'Tidal Turn', 'Red Fox Bend', 'The Narrows', 'Twin Elbows', 'Moonrise'],
    serpent: ['Serpent', 'Sidewinder', 'Tidewater Tangle', 'Windward Weave', 'Old Lantern Loop', 'Foghorn Twist', 'Bramble Snake', 'Three Sisters', 'Dune Weave', 'Copperhead', 'Mermaid Mile', 'Long Way Home']
  };

  window.GolfConfig = {
    GAME_INFO,
    COURSE_SETTINGS,
    CLUBS,
    PHYSICS_SETTINGS,
    CAMERA_SETTINGS,
    TIMING_AND_FX_SETTINGS,
    MAP_SETTINGS,
    AUDIO_SETTINGS,
    FLOWER_FIELD_SETTINGS,
    SOLID_COLOR_PALETTE,
    ENVIRONMENT_DETAIL_SETTINGS,
    HOLE_NAME_POOLS
  };
})();
