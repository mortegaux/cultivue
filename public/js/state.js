export const state = {
  user: null,
  gardens: [],
  locations: [],
  seeds: [],
  gardenTypes: [],
  metrics: [],
  settings: {},
  selectedGardenId: null,
  currentPage: 'dashboard',
  currentLogMetric: 'ph',
  charts: {},
  tasksFilter: 'active',
  tasksPriorityFilter: 'all',
  tasksSearch: '',
  calendarMonth: new Date().getMonth() + 1,
};

export const SECONDARY_PAGES = new Set(['calendar', 'plants', 'seeds', 'locations', 'devices', 'settings']);
