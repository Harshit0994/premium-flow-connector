function aspectStrategies(ratio) {
  const rx = `(?<!\\d)${ratio}(?!\\d)`;
  return [
    { kind: "text", text: rx, tag: '[role="menuitemradio"]' },
    { kind: "text", text: rx, role: "radio" },
    { kind: "text", text: rx, role: "tab" },
    { kind: "text", text: rx },
    { kind: "aria", label: ratio, tag: "button" }
  ];
}

const ALL_RATIOS = [
  "16:9", "9:16", "1:1", "4:3", "3:4", "21:9",
  "3:2", "2:3", "5:4", "4:5", "8:1", "1:8", "4:1", "1:4"
];

export const SELECTORS = {
  promptInput: [
    { kind: "css", css: 'textarea[placeholder*="want to create" i]' },
    { kind: "css", css: 'div[contenteditable="true"][role="textbox"]' },
    { kind: "css", css: 'div[contenteditable="true"]' },
    { kind: "css", css: "textarea" }
  ],
  submitButton: [
    { kind: "text", text: "arrow_forward.*create", role: "button" },
    { kind: "aria", label: "generate", tag: "button" },
    { kind: "aria", label: "submit", tag: "button" },
    { kind: "aria", label: "send", tag: "button" },
    { kind: "css", css: 'button[type="submit"]' }
  ],
  creditWarning: [
    { kind: "aria", label: "insufficient credits", tag: "button" },
    { kind: "css", css: "flow-credit-warning-button button" }
  ],
  settingsPanelOpen: [
    { kind: "css", css: 'flow-toggles[aria-label="Mode"]' },
    { kind: "css", css: ".cdk-overlay-pane flow-toggles" },
    { kind: "css", css: '[role="radiogroup"] button[role="radio"]' }
  ],
  settingsPill: [
    { kind: "text", text: "crop_.*x[1-9]", role: "button" },
    { kind: "aria", label: "model" }
  ],
  modelPill: [
    { kind: "css", css: 'button[aria-label="Select model family"]' },
    { kind: "text", text: "^[^:]*arrow_drop_down$", role: "button" }
  ],
  aspectMenuTrigger: [
    { kind: "css", css: "button.aspect-ratio-menu-trigger" },
    { kind: "text", text: "\\d:\\d+\\s*arrow_drop_down$", role: "button" }
  ],
  tabImage: [
    { kind: "text", text: "^image\\s*image$", role: "radio" },
    { kind: "text", text: "^image\\s*image$", role: "tab" }
  ],
  tabVideo: [
    { kind: "text", text: "^videocam\\s*video$", role: "radio" },
    { kind: "text", text: "^videocam\\s*video$", role: "tab" },
    { kind: "text", text: "^videocam\\s*\\S", role: "radio" }
  ],
  tabFrames: [
    { kind: "text", text: "^crop_free\\s*frames$", role: "radio" },
    { kind: "text", text: "^crop_free\\s*frames$", role: "tab" },
    { kind: "text", text: "^crop_free\\s*\\S", role: "radio" }
  ],
  tabIngredients: [
    { kind: "text", text: "^chrome_extension\\s*ingredients$", role: "radio" },
    { kind: "text", text: "^chrome_extension\\s*ingredients$", role: "tab" },
    { kind: "text", text: "^chrome_extension\\s*\\S", role: "radio" }
  ],
  durationSlider: [
    { kind: "css", css: '.duration-slider input[type="range"]' },
    { kind: "css", css: 'input[type="range"][aria-label="Length" i]' }
  ],
  durationChip_4s: [{ kind: "text", text: "^\\s*4s\\s*$", role: "radio" }, { kind: "text", text: "^\\s*4s\\s*$", role: "tab" }],
  durationChip_6s: [{ kind: "text", text: "^\\s*6s\\s*$", role: "radio" }, { kind: "text", text: "^\\s*6s\\s*$", role: "tab" }],
  durationChip_8s: [{ kind: "text", text: "^\\s*8s\\s*$", role: "radio" }, { kind: "text", text: "^\\s*8s\\s*$", role: "tab" }],
  durationChip_10s: [{ kind: "text", text: "^\\s*10s\\s*$", role: "radio" }, { kind: "text", text: "^\\s*10s\\s*$", role: "tab" }],
  modelOption_nanoBananaPro: [
    { kind: "text", text: "^[^a-z]*nano banana (pro|3)[^a-z]*$", role: "menuitem" },
    { kind: "text", text: "^[^a-z]*nano banana (pro|3)[^a-z]*$", role: "option" },
    { kind: "text", text: "^[^a-z]*nano banana (pro|3)[^a-z]*$" }
  ],
  modelOption_nanoBanana2: [
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*$", role: "menuitem" },
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*$", role: "option" },
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*$" }
  ],
  modelOption_nanoBanana2Lite: [
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*lite[^a-z]*$", role: "menuitem" },
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*lite[^a-z]*$", role: "option" },
    { kind: "text", text: "^[^a-z]*nano banana 2[^a-z]*lite[^a-z]*$" }
  ],
  modelOption_omniFlash: [
    { kind: "text", text: "omni\\b.*\\b1\\.2\\b" },
    { kind: "text", text: "omni\\b.*\\b1\\.1\\b" },
    { kind: "text", text: "omni\\b.*\\bflash$" },
    { kind: "text", text: "omni flash$" }
  ],
  modelOption_veo31Lite: [{ kind: "text", text: "veo 3\\.1\\s*-?\\s*lite$" }],
  modelOption_veo31LiteLowerPriority: [{ kind: "text", text: "veo 3\\.1\\s*-?\\s*lite\\s*\\[?\\s*low(?:er)? priority\\s*\\]?$" }],
  modelOption_veo31Fast: [{ kind: "text", text: "veo 3\\.1\\s*-?\\s*fast$" }],
  modelOption_veo31Quality: [{ kind: "text", text: "veo 3\\.1\\s*-?\\s*quality$" }],
  ...Object.fromEntries(ALL_RATIOS.map((r) => [`aspectOption_${r.replace(":", "_")}`, aspectStrategies(r)])),
  outputCountChip_1: [{ kind: "text", text: "^\\s*x1\\s*$", role: "radio" }, { kind: "text", text: "^\\s*x1\\s*$", role: "tab" }, { kind: "text", text: "^\\s*x1\\s*$", role: "button" }],
  outputCountChip_2: [{ kind: "text", text: "^\\s*x2\\s*$", role: "radio" }, { kind: "text", text: "^\\s*x2\\s*$", role: "tab" }, { kind: "text", text: "^\\s*x2\\s*$", role: "button" }],
  outputCountChip_3: [{ kind: "text", text: "^\\s*x3\\s*$", role: "radio" }, { kind: "text", text: "^\\s*x3\\s*$", role: "tab" }, { kind: "text", text: "^\\s*x3\\s*$", role: "button" }],
  outputCountChip_4: [{ kind: "text", text: "^\\s*x4\\s*$", role: "radio" }, { kind: "text", text: "^\\s*x4\\s*$", role: "tab" }, { kind: "text", text: "^\\s*x4\\s*$", role: "button" }],
  attachButton: [
    { kind: "css", css: 'button[aria-label="Add ingredients to the prompt box"]' },
    { kind: "css", css: 'button[aria-label="Add media menu"]' },
    { kind: "css", css: 'button[aria-haspopup="dialog"]' },
    { kind: "text", text: "add_2.*create", role: "button" }
  ],
  frameSlotStart: [
    { kind: "text", text: "^start$" },
    { kind: "aria", label: "start frame" },
    { kind: "css", css: ".ingredient-bar-container > div.frame-trigger:first-of-type > button" }
  ],
  frameSlotEnd: [
    { kind: "text", text: "^end$" },
    { kind: "aria", label: "end frame" },
    { kind: "css", css: ".ingredient-bar-container > div.frame-trigger:last-of-type > button" }
  ],
  assetSearchInput: [
    { kind: "css", css: "#add-menu-input" },
    { kind: "css", css: 'input[placeholder*="search asset" i]' },
    { kind: "aria", label: "search assets", tag: "input" }
  ],
  uploadMediaButton: [
    { kind: "css", css: 'button[aria-label="Upload media"]' },
    { kind: "css", css: 'button[aria-label="Upload"]' },
    { kind: "text", text: "upload media", role: "button" },
    { kind: "aria", label: "upload media" }
  ],
  addToPromptButton: [
    { kind: "text", text: "add to prompt", role: "button" },
    { kind: "aria", label: "add to prompt" }
  ],
  promptReferenceRemove: [
    { kind: "text", text: "^cancel", role: "button" },
    { kind: "css", css: "flow-ingredient-bar .ingredient-bar-container button.chip-container" }
  ],
  fileInput: [{ kind: "css", css: 'input[type="file"]', hidden: true }],
  resultImage: [
    { kind: "css", css: "flow-image-tile img[data-media-id]" },
    { kind: "css", css: "img[data-media-id][src*='flow-content.google']" },
    { kind: "css", css: "img[src*='media.getMediaUrlRedirect']" },
    { kind: "css", css: "img[src*='/generated/']" },
    { kind: "css", css: "img[src^='blob:']" }
  ],
  resultVideo: [
    { kind: "css", css: "flow-video-tile img.thumbnail" },
    { kind: "css", css: "flow-video-tile img" },
    { kind: "css", css: "video[src*='flow-content.google']", hidden: true },
    { kind: "css", css: "video source[src*='flow-content.google']", hidden: true },
    { kind: "css", css: "video[src]", hidden: true }
  ],
  qualityOption_2k: [{ kind: "text", text: "^2k", role: "menuitem" }],
  qualityOption_1080p: [{ kind: "text", text: "^1080p", role: "menuitem" }],
  newProjectButton: [
    { kind: "css", css: "button.new-project-button" },
    { kind: "css", css: "button.projects-grid-new-project-button" },
    { kind: "text", text: "^add(?:_2)?\\s*new project$", role: "button" }
  ],
  clipEditorDone: [
    { kind: "text", text: "^\\s*done\\s*$", role: "button" },
    { kind: "aria", label: "^done$" }
  ],
  extendTrigger: [
    { kind: "css", css: 'button[data-add-button="true"]' },
    { kind: "text", text: "^add\\s*add clip$", role: "button" }
  ],
  extendMenuItem: [{ kind: "text", text: "extend \\(", role: "menuitem" }],
  extendModeIndicator: [
    { kind: "text", text: "what happens next" },
    { kind: "text", text: "prompt to extend" }
  ],
  moderationToast: [
    { kind: "text", text: "content (policy|moderat)|blocked|violat|unable to generate|can.?t generate" },
    { kind: "css", css: "[role='alert']:not(#__next-route-announcer__)" }
  ],
  unusualActivityToast: [
    { kind: "text", text: "unusual activity|try again later|suspicious activity|automated (traffic|requests)|rate limit", tag: "[role='alert'], flow-snackbar, mat-snack-bar-container" }
  ],
  loginIndicator: [
    { kind: "text", text: "^\\s*(sign in|log in)\\s*$", role: "button" },
    { kind: "css", css: "a[href*='accounts.google.com/ServiceLogin'], a[href*='accounts.google.com/signin']" }
  ]
};

export const HEALTHCHECK_KEYS = [
  "promptInput",
  "submitButton",
  "settingsPill",
  "modelPill",
  "aspectMenuTrigger",
  "durationSlider",
  "attachButton",
  "uploadMediaButton",
  "resultImage",
  "resultVideo",
  "newProjectButton",
  "creditWarning",
  "moderationToast",
  "unusualActivityToast"
];

export const MODEL_OPTION_KEY = {
  "nano-banana-3": "modelOption_nanoBananaPro",
  "nano-banana-pro": "modelOption_nanoBananaPro",
  "nano-banana-2": "modelOption_nanoBanana2",
  "nano-banana-2-lite": "modelOption_nanoBanana2Lite",
  "omni-flash": "modelOption_omniFlash",
  "veo-3.1-lite": "modelOption_veo31Lite",
  "veo-3.1-lite-lower-priority": "modelOption_veo31LiteLowerPriority",
  "veo-3.1-fast": "modelOption_veo31Fast",
  "veo-3.1-quality": "modelOption_veo31Quality"
};