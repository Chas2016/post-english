(() => {
  'use strict';

  const get = (id) => document.getElementById(id);
  const steps = ['read', 'saved', 'review'];
  const explain = get('explain');
  const explanation = get('explanation');
  const form = get('review-form');
  const result = get('review-result');

  function showStep(step) {
    for (const name of steps) get(name + '-step').hidden = name !== step;
    get(step + '-heading').focus();
  }

  explain.addEventListener('click', () => {
    explanation.hidden = !explanation.hidden;
    explain.setAttribute('aria-expanded', String(!explanation.hidden));
    if (!explanation.hidden) get('explanation-heading').focus();
  });

  get('save').addEventListener('click', () => showStep('saved'));
  get('next-post').addEventListener('click', () => showStep('review'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const answer = new FormData(form).get('answer');
    if (!answer) return;
    const heading = get('result-heading');
    heading.textContent = answer === 'launch' ? '答对了：推出新项目' : '这次的答案是：推出新项目';
    form.hidden = true;
    result.hidden = false;
    heading.focus();
  });

  get('restart').addEventListener('click', () => {
    form.reset();
    form.hidden = false;
    result.hidden = true;
    explanation.hidden = true;
    explain.setAttribute('aria-expanded', 'false');
    showStep('read');
  });
})();
