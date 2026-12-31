var practiceQuestions = [
  {
    id: 'apollo-11', prompt: 'Did Apollo 11 land on the Moon in July 1969?', yes: true,
    explanation: 'Apollo 11 landed on the Moon on July 20, 1969.',
    source: 'NASA · Apollo 11', url: 'https://www.nasa.gov/mission/apollo-11/', date: '1969-07-20'
  },
  {
    id: 'voyager-1', prompt: 'Did Voyager 1 launch in August 1977?', yes: false,
    explanation: 'Voyager 1 launched on September 5, 1977.',
    source: 'NASA · Voyager 1', url: 'https://science.nasa.gov/mission/voyager/voyager-1/', date: '1977-09-05'
  },
  {
    id: 'perseverance', prompt: 'Did the Perseverance rover land in Jezero Crater?', yes: true,
    explanation: 'Perseverance landed in Jezero Crater on February 18, 2021.',
    source: 'NASA · Mars 2020 Perseverance', url: 'https://science.nasa.gov/mission/mars-2020-perseverance/', date: '2021-02-18'
  },
  {
    id: 'webb', prompt: 'Did the James Webb Space Telescope launch in 2020?', yes: false,
    explanation: 'Webb launched on December 25, 2021.',
    source: 'NASA · Webb', url: 'https://science.nasa.gov/mission/webb/', date: '2021-12-25'
  },
  {
    id: 'declaration', prompt: 'Is the U.S. Declaration of Independence dated July 4, 1776?', yes: true,
    explanation: 'The Declaration is headed “In Congress, July 4, 1776.”',
    source: 'U.S. National Archives · Declaration transcript',
    url: 'https://www.archives.gov/founding-docs/declaration-transcript', date: '1776-07-04'
  },
  {
    id: 'artemis-1', prompt: 'Did Artemis I carry astronauts?', yes: false,
    explanation: 'Artemis I was an uncrewed test flight that launched on November 16, 2022.',
    source: 'NASA · Artemis I', url: 'https://www.nasa.gov/mission/artemis-i/', date: '2022-11-16'
  },
  {
    id: 'voyager-2', prompt: 'Did Voyager 2 launch in 1977?', yes: true,
    explanation: 'Voyager 2 launched on August 20, 1977.',
    source: 'NASA · Voyager 2', url: 'https://science.nasa.gov/mission/voyager/voyager-2/', date: '1977-08-20'
  },
  {
    id: 'apollo-17', prompt: 'Did Apollo 17 splash down in November 1972?', yes: false,
    explanation: 'Apollo 17 splashed down on December 19, 1972.',
    source: 'NASA · Apollo 17', url: 'https://www.nasa.gov/mission/apollo-17/', date: '1972-12-19'
  }
];

if (typeof module === 'object' && module.exports) module.exports = practiceQuestions;

function readPracticeResults() {
  var raw = localStorage.getItem(CONSTANTS.practiceKey);
  var results = raw === null ? [] : JSON.parse(raw);
  var seen = new Set();
  if (!Array.isArray(results) || !results.every(function(result) {
    if (!result || !isProbability(result.probability) || seen.has(result.id) ||
        typeof result.id !== 'string') return false;
    seen.add(result.id);
    return true;
  })) throw new Error('Invalid practice results.');
  return results;
}

// Results from every set share one list, so calibration builds up across sets.
var practicePacks = [];
var practicePack;

function findPracticeQuestion(id) {
  for (var i = 0; i < practicePacks.length; i++) {
    var question = practicePacks[i].questions.find(function(item) { return item.id === id; });
    if (question) return question;
  }
}

function resultsInPack(results) {
  return results.filter(function(result) {
    return practicePack.questions.some(function(question) { return question.id === result.id; });
  });
}

function renderPracticePacks() {
  var picker = document.getElementById('practicePacks');
  picker.replaceChildren.apply(picker, practicePacks.map(function(pack) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'practice-pack';
    button.setAttribute('aria-pressed', String(pack === practicePack));
    button.textContent = pack.title;
    button.addEventListener('click', function() {
      practicePack = pack;
      renderPracticePacks();
      renderPractice();
      picker.querySelector('[aria-pressed="true"]').focus();
    });
    return button;
  }));
  document.getElementById('practicePackDescription').textContent = practicePack.description;
}

function initPractice() {
  DecisionQuestionPacks.loadQuestionPacks().then(function(packs) {
    practicePacks = packs;
    practicePack = packs[0];
    renderPracticePacks();
    if (currentView === 'practice') renderPractice();
  });
  var probability = document.getElementById('practiceProbability');
  var form = document.getElementById('practiceForm');
  var status = document.getElementById('practiceStatus');
  probability.addEventListener('input', function() {
    document.getElementById('practiceProbabilityValue').value = probability.value + '%';
  });
  form.addEventListener('submit', function(event) {
    event.preventDefault();
    try {
      var results = readPracticeResults();
      var question = findPracticeQuestion(form.dataset.question);
      if (!question || results.some(function(result) { return result.id === question.id; })) {
        renderPractice();
        return;
      }
      var result = { id: question.id, probability: Number(probability.value) };
      results.push(result);
      localStorage.setItem(CONSTANTS.practiceKey, JSON.stringify(results));
      renderPractice(result);
      document.getElementById('practiceFeedback').focus();
    } catch {
      status.textContent = 'Could not save practice results in this browser.';
    }
  });
  document.getElementById('practiceNext').addEventListener('click', function() {
    renderPractice();
    if (!form.classList.contains('hidden')) document.getElementById('practiceQuestion').focus();
    else if (!document.getElementById('practiceSummary').classList.contains('hidden')) {
      document.getElementById('practiceSummaryTitle').focus();
    } else status.focus();
  });
  document.getElementById('exportPractice').addEventListener('click', function() {
    try {
      downloadStore(JSON.stringify(readPracticeResults()), 'decision-engine-practice.json');
    } catch {
      status.textContent = 'Could not export practice results.';
    }
  });
  function resetPractice() {
    if (!confirm('Reset your answers to “' + practicePack.title + '”? Your other practice sets and your decisions stay unchanged.')) return;
    try {
      var keep = [];
      try {
        var saved = readPracticeResults();
        var inPack = resultsInPack(saved);
        keep = saved.filter(function(result) { return !inPack.includes(result); });
      } catch { /* Unreadable results are cleared. */ }
      if (keep.length) localStorage.setItem(CONSTANTS.practiceKey, JSON.stringify(keep));
      else localStorage.removeItem(CONSTANTS.practiceKey);
      renderPractice();
      status.textContent = 'Practice results reset.';
      return true;
    } catch {
      status.textContent = 'Could not reset practice results in this browser.';
    }
  }
  document.getElementById('resetPractice').addEventListener('click', resetPractice);
  document.getElementById('practiceRecord').addEventListener('click', recordDecision);
  document.getElementById('practiceAgain').addEventListener('click', function() {
    if (resetPractice()) document.getElementById('practiceQuestion').focus();
  });
}

function renderPractice(answered) {
  var status = document.getElementById('practiceStatus');
  var form = document.getElementById('practiceForm');
  var next = document.getElementById('practiceNext');
  var feedback = document.getElementById('practiceFeedback');
  var progress = document.getElementById('practiceProgress');
  status.textContent = '';
  progress.textContent = '';
  form.classList.add('hidden');
  next.classList.add('hidden');
  feedback.classList.add('hidden');
  document.getElementById('practiceSummary').classList.add('hidden');
  if (!practicePack) return;

  var results;
  try {
    results = readPracticeResults();
  } catch {
    renderPracticeCalibration([]);
    status.textContent = 'Could not read your practice results. Use Reset practice to start again.';
    return;
  }
  renderPracticeCalibration(results);
  results = resultsInPack(results);
  progress.textContent = results.length + ' of ' + practicePack.questions.length + ' answered';
  if (results.length === practicePack.questions.length) renderPracticeSummary(results);

  if (answered) {
    var answeredQuestion = findPracticeQuestion(answered.id);
    var credence = answeredQuestion.yes ? answered.probability : 100 - answered.probability;
    var brier = computeBrierScore(answered.probability, answeredQuestion.yes ? 'occurred' : 'did_not_occur');
    feedback.innerHTML = '<h3>Verified answer: ' + (answeredQuestion.yes ? 'Yes' : 'No') + '</h3>' +
      '<p>You gave the right answer a <strong>' + credence + '%</strong> chance. ' +
      (credence >= 80 ? 'Confident, and right.' : credence > 50 ? 'Leaning the right way.' : credence === 50 ? 'You called it a coin flip.' :
        credence > 20 ? 'Leaning the wrong way.' : 'Confident, and wrong. These are the ones worth remembering.') + '</p>' +
      '<p>' + answeredQuestion.explanation + '</p>' +
      '<p>Brier score: <strong>' + brier.toFixed(2) + '</strong> (0 is perfect, 0.25 is a coin flip, 1 is certain and wrong)</p>' +
      '<p>Source: <a href="' + answeredQuestion.url + '">' + answeredQuestion.source + '</a>' +
      (answeredQuestion.date ? ' · Event date: <time datetime="' + answeredQuestion.date + '">' + formatDate(answeredQuestion.date) + '</time>' : '') + '</p>';
    feedback.classList.remove('hidden');
    next.textContent = results.length < practicePack.questions.length ? 'Next question' : 'See how you did';
    next.classList.remove('hidden');
    return;
  }

  var question = practicePack.questions.find(function(item) {
    return !results.some(function(result) { return result.id === item.id; });
  });
  if (!question) {
    status.textContent = 'You have finished this set. Pick another, or reset it to start again.';
    return;
  }
  form.dataset.question = question.id;
  document.getElementById('practiceQuestion').textContent = question.prompt;
  form.reset();
  document.getElementById('practiceProbabilityValue').value = '50%';
  form.classList.remove('hidden');
}

function renderPracticeSummary(results) {
  var scored = results.map(function(result) {
    var question = findPracticeQuestion(result.id);
    return { question: question, probability: result.probability,
      gap: Math.abs(result.probability - (question.yes ? 100 : 0)) };
  }).sort(function(a, b) { return a.gap - b.gap; });
  var best = scored[0];
  var review = scored[scored.length - 1];
  var closer = scored.filter(function(result) { return result.gap < 50; }).length;
  function describe(result) {
    return result.question.prompt + ' You forecast ' + result.probability + '% yes. Answer: ' +
      (result.question.yes ? 'Yes.' : 'No.');
  }
  document.getElementById('practiceStrength').textContent = closer + ' of ' + scored.length +
    ' forecasts favored the verified outcome. Smallest gap: ' + describe(best);
  document.getElementById('practiceReview').textContent = review.gap ? 'Largest gap: ' + describe(review) :
    'No gaps in this pack. Try another session or record a decision.';
  document.getElementById('practiceSummary').classList.remove('hidden');
}

function renderPracticeCalibration(results) {
  var entries = results.filter(function(result) { return findPracticeQuestion(result.id); }).map(function(result) {
    var question = findPracticeQuestion(result.id);
    var outcome = question.yes ? 'occurred' : 'did_not_occur';
    return {
      forecastProbability: result.probability,
      status: 'resolved',
      resolution: { outcome: outcome, brierScore: computeBrierScore(result.probability, outcome) }
    };
  });
  var stats = getSummaryStats(entries);
  document.getElementById('practiceAverage').textContent = stats.avgBrier === null
    ? 'No practice forecasts yet.'
    : 'Average Brier score: ' + stats.avgBrier.toFixed(2) + ' (' + stats.binaryResolved + ' scored)';
  document.getElementById('practiceBins').innerHTML = getCalibrationBins(entries).map(function(bin) {
    return '<tr><td>' + bin.label + '</td><td>' + bin.count + '</td><td>' +
      (bin.avgForecast === null ? '—' : Math.round(bin.avgForecast) + '%') + '</td><td>' +
      (bin.hitRate === null ? '—' : Math.round(bin.hitRate) + '%') + '</td><td>' +
      formatCalibrationInterval(bin.interval) + '</td></tr>';
  }).join('');
}
