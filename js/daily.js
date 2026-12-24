const dailyActivityKey = 'dfe_daily_activity';
const practiceDaysThisPage = new Set();

function initDailyActivity() {
  let timer;

  function refresh() {
    clearTimeout(timer);
    if (document.hidden) return;

    renderDailyActivity();
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    timer = setTimeout(refresh, midnight - now);
  }

  document.addEventListener('visibilitychange', refresh);
  refresh();
}

function getPracticeDays() {
  const dates = JSON.parse(localStorage.getItem(dailyActivityKey));
  if (dates === null) return [];
  if (!Array.isArray(dates) || !dates.every(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))) {
    throw new Error('Invalid daily activity.');
  }
  return dates;
}

function recordPracticeDay() {
  const today = formatInputDate(new Date());
  practiceDaysThisPage.add(today);
  try {
    const dates = getPracticeDays();
    if (!dates.includes(today)) {
      localStorage.setItem(dailyActivityKey, JSON.stringify(dates.concat(today)));
    }
  } catch {
    // Practice has already been saved, so keep today's progress visible for this page.
  }
  renderDailyActivity();
}

function renderDailyActivity() {
  const days = new Set(practiceDaysThisPage);
  let unavailable = false;
  try {
    for (const date of getPracticeDays()) days.add(date);
  } catch {
    unavailable = true;
  }
  try {
    for (const entry of getAllEntries()) days.add(formatInputDate(new Date(entry.createdAt)));
  } catch {
    unavailable = true;
  }

  const day = new Date();
  day.setHours(12, 0, 0, 0);
  const done = days.has(formatInputDate(day));
  if (!done) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (days.has(formatInputDate(day))) {
    streak++;
    day.setDate(day.getDate() - 1);
  }

  const todayText = done ? 'Today: Done' : unavailable ? 'Today: Progress unavailable' :
    'Today: 0 of 1 (save a decision or answer 1 practice question)';
  const streakText = unavailable ? 'Streak unavailable' : streak ? 'Streak: ' + streak + (streak === 1 ? ' day' : ' days') :
    'No active streak yet';
  document.querySelectorAll('.daily-activity').forEach(indicator => {
    const [todayStatus, streakStatus] = indicator.children;
    if (todayStatus.textContent !== todayText) todayStatus.textContent = todayText;
    if (streakStatus.textContent !== streakText) streakStatus.textContent = streakText;
  });
}
