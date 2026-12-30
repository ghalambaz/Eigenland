import { date, rich, t } from '../lib/i18n';

// The short honest texts under the travel times.
export function TimetableNote({ day }: { day: string }) {
  return <p className="tiny">{day ? t('hvv timetable, working day {date}, start between 7:30 and 8:30', { date: date(day, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('No timetable yet: the collector must run first')}</p>;
}
export function RoadNote() {
  return <p className="tiny">{t('Car and bicycle times are without traffic jams.')}<br />
    {rich('Routes: {service}, map data © OpenStreetMap contributors', { service: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer" dir="ltr">FOSSGIS (routing.openstreetmap.de)</a> })}{' · '}
    <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">{t('Fix the map')}</a><br />{t('Start and target are sent to this service.')}</p>;
}
export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <p className="row" style={{ margin: '6px 0' }}><span className="tag warn">{message}</span><button type="button" className="btn small" onClick={onRetry}>{t('Try again')}</button></p>;
}
