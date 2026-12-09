import { requestExpandedMode } from '@devvit/web/client';

const startButton = document.querySelector<HTMLButtonElement>('#start-button');
const dateElement = document.querySelector<HTMLSpanElement>('#challenge-date');

if (!startButton || !dateElement) {
  throw new Error('The daily challenge splash is missing required elements.');
}

dateElement.textContent = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeZone: 'UTC',
}).format(new Date());

startButton.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});
