/** The display codes and views Carrier knows (docs/art.md, Mci.php, BoardCodes.php). */

export interface DisplayCode {
  code: string;
  label: string;
  group: 'Caller' | 'System' | 'Connection' | 'Board';
  sample: string;
}

export const DISPLAY_CODES: DisplayCode[] = [
  { code: 'UN', group: 'Caller', label: 'Handle', sample: 'Phosphor' },
  { code: 'UR', group: 'Caller', label: 'Real name', sample: 'Ada Lovelace' },
  { code: 'LO', group: 'Caller', label: 'Location', sample: 'Bergen, Norway' },
  { code: 'UE', group: 'Caller', label: 'E-mail', sample: 'phosphor@example.net' },
  { code: 'UI', group: 'Caller', label: 'User number', sample: '42' },
  { code: 'UC', group: 'Caller', label: 'Number of calls', sample: '1337' },
  { code: 'PS', group: 'Caller', label: 'Number of posts', sample: '88' },
  { code: 'SL', group: 'Caller', label: 'Security level', sample: '20' },
  { code: 'SD', group: 'Caller', label: 'Security level name', sample: 'Regular' },
  { code: 'UT', group: 'Caller', label: 'Theme title', sample: 'Neon' },
  { code: 'MS', group: 'Caller', label: 'Member since', sample: '2026-01-14' },
  { code: 'LD', group: 'Caller', label: 'Previous call', sample: '2026-11-27 23:12' },
  { code: 'TL', group: 'Caller', label: 'Minutes left today', sample: '60' },
  { code: 'TR', group: 'Caller', label: 'Minutes left today', sample: '60' },
  { code: 'ON', group: 'Caller', label: 'Minutes online this call', sample: '7' },
  { code: 'BN', group: 'System', label: 'Board name', sample: 'The Neon Basement' },
  { code: 'SN', group: 'System', label: 'Sysop name', sample: 'Sysop' },
  { code: 'BL', group: 'System', label: 'Board location', sample: 'Somewhere on the net' },
  { code: 'BT', group: 'System', label: 'Board tagline', sample: 'Est. 1994. Still online.' },
  { code: 'VN', group: 'System', label: 'Carrier version', sample: '1.0.0' },
  { code: 'VL', group: 'System', label: 'Carrier v + version', sample: 'Carrier v1.0.0' },
  { code: 'OS', group: 'System', label: 'OS family', sample: 'Linux' },
  { code: 'PV', group: 'System', label: 'PHP version', sample: '8.5.13' },
  { code: 'DT', group: 'System', label: 'Date', sample: '2026-11-28' },
  { code: 'CT', group: 'System', label: 'Time', sample: '21:04' },
  { code: 'DW', group: 'System', label: 'Weekday', sample: 'Saturday' },
  { code: 'ND', group: 'System', label: 'Node', sample: '3' },
  { code: 'MN', group: 'System', label: 'Number of nodes', sample: '16' },
  { code: 'AN', group: 'System', label: 'Callers online', sample: '4' },
  { code: 'UP', group: 'System', label: 'Uptime', sample: '3d 4h' },
  { code: 'IP', group: 'Connection', label: 'Caller address', sample: '192.0.2.17' },
  { code: 'PR', group: 'Connection', label: 'Protocol', sample: 'SSH' },
  { code: 'TE', group: 'Connection', label: 'Terminal type', sample: 'xterm-256color' },
  { code: 'EN', group: 'Connection', label: 'Encoding', sample: 'UTF-8' },
  { code: 'SW', group: 'Connection', label: 'Screen width', sample: '80' },
  { code: 'SH', group: 'Connection', label: 'Screen height', sample: '25' },
  { code: 'SZ', group: 'Connection', label: 'Screen size', sample: '80x25' },
  { code: 'BD', group: 'Connection', label: 'Baud rate', sample: 'max' },
  { code: 'MD', group: 'Connection', label: 'Activity', sample: 'Reading oneliners' },
  { code: 'NM', group: 'Board', label: 'Unread e-mail', sample: '2' },
  { code: 'TC', group: 'Board', label: 'Total calls', sample: '48213' },
  { code: 'TU', group: 'Board', label: 'Total users', sample: '311' },
  { code: 'TM', group: 'Board', label: 'Total messages', sample: '9042' },
  { code: 'LC', group: 'Board', label: 'Last caller', sample: 'Cyberia' },
  { code: 'RR', group: 'Board', label: 'Random oneliner', sample: 'The modem sings at midnight' },
  { code: 'MA', group: 'Board', label: 'Current message area', sample: 'General chatter' },
];

export const CODE_MAP = new Map(DISPLAY_CODES.map((c) => [c.code, c]));

export const isKnownCode = (code: string): boolean => CODE_MAP.has(code);

/** Pipe screen codes Carrier's interpreter acts on inside art (the rest are printed as written). */
export const ART_PIPE_CODES = ['CL', 'CR', 'PA', 'BE'];

export interface ViewType {
  type: string;
  label: string;
  /** Screens that read this view. */
  screens: string[];
  defaultWidth: number;
  fill: string;
}

export const VIEW_TYPES: ViewType[] = [
  { type: 'VM', label: 'Vertical lightbar', screens: ['matrix', 'main', 'doors'], defaultWidth: 24, fill: '' },
  { type: 'HM', label: 'Horizontal lightbar', screens: ['matrix', 'main', 'doors'], defaultWidth: 4, fill: '' },
  { type: 'ET', label: 'Input field', screens: ['login'], defaultWidth: 24, fill: '_' },
  { type: 'TL', label: 'List start', screens: ['oneliners'], defaultWidth: 4, fill: '' },
];

export const VIEW_INFO: Record<string, string> = {
  VM1: 'Vertical lightbar: one menu option per row from the marker down',
  HM1: 'Horizontal lightbar: options side by side from the marker',
  ET1: 'Handle field on login art',
  ET2: 'Password field on login art',
  TL1: 'Where the oneliner list starts on oneliners art',
};

/** Sample menu options for previewing lightbars, per screen (from the board's Menus.php). */
export const MENU_OPTIONS: Record<string, { key: string; label: string }[]> = {
  matrix: [
    { key: 'L', label: 'Log in' },
    { key: 'A', label: 'Apply for an account' },
    { key: 'W', label: "Who's online" },
    { key: 'G', label: 'Hang up' },
  ],
  main: [
    { key: 'M', label: 'Message areas' },
    { key: 'E', label: 'E-mail  (|NM new)' },
    { key: 'C', label: 'Teleconference' },
    { key: 'D', label: 'Door games' },
    { key: 'O', label: 'Oneliners' },
    { key: 'B', label: 'Bulletins' },
    { key: 'V', label: 'Voting booth' },
    { key: 'W', label: "Who's online" },
    { key: 'L', label: 'Last callers' },
    { key: 'U', label: 'User list' },
    { key: 'P', label: 'Page a node' },
    { key: 'Y', label: 'Page the sysop' },
    { key: 'F', label: 'Feedback to sysop' },
    { key: 'I', label: 'System info' },
    { key: 'S', label: 'Your settings' },
    { key: 'G', label: 'Goodbye' },
  ],
  doors: [
    { key: '1', label: 'Glowcrawl' },
    { key: '2', label: 'Viper' },
    { key: '3', label: 'Hi-Lo Casino' },
    { key: '4', label: 'The Oracle (external door)' },
    { key: 'Q', label: 'Back to main' },
  ],
};

/** Sample oneliners for previewing %TL1. */
export const SAMPLE_ONELINERS = [
  ['11/27', 'Cyberia', 'Anyone up for a game of Viper?'],
  ['11/27', 'Phosphor', 'New art in the main menu, thanks sysop'],
  ['11/28', 'Nightowl', 'The modem sings at midnight'],
  ['11/28', 'Gopher', 'Greetings from the other side of the net'],
];

/** Theme strings the preview uses (theme.php of the default and amber themes). */
export const THEMES: Record<string, { name: string; normal: string; focus: string; passwordChar: string }> = {
  default: { name: 'Neon (default)', normal: '|07|16', focus: '|15|19', passwordChar: '*' },
  amber: { name: 'Amber', normal: '|06|16', focus: '|00|22', passwordChar: '*' },
};
