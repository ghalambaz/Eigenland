import type { Criterion, Parts } from '../lib/score';
import { serverText, t } from '../lib/i18n';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { Values } from '../lib/calc';

export interface Source {
  key: string; kind: 'land' | 'transport' | 'places' | 'lockers' | 'flood' | 'noise' | 'people'; state: string; title: string; attribution: string;
  status: 'none' | 'running' | 'ok' | 'failed'; message: string; zones: number;
  lastOk: string | null; finishedAt: string | null; inArea: boolean;
  links: string[];
}
export interface AppState {
  version: string; // changes when the map has new data
  area: { label: string; geometry: MultiPolygon; bounds: [number, number, number, number]; updatedAt: string };
  sources: Source[]; live: { title: string; url: string }[]; missingStates: string[]; values: Values | null;
}
export interface DistrictProps { id: string; name: string; state: string; value: number | null; active: boolean; whole: boolean }
export type Districts = FeatureCollection<MultiPolygon | Polygon, DistrictProps>;
export interface Zone {
  id: string; source: string; state: string; name: string | null; municipality: string | null; value: number;
  kind: 'house' | 'flat' | 'other'; use: string | null; plotSize: number | null; refDate: string | null; priceScore: number | null;
}
export type PlaceKind = 'station' | 'bus' | 'supermarket' | 'shopping' | 'restaurant' | 'fastfood' | 'doctor' | 'pharmacy' | 'service' | 'locker' | 'fuel' | 'kindergarten' | 'school' | 'culture';
export interface Near { name: string | null; distance: number; walk: number; // walk = minutes, an estimate
  modes: string | null; lines: string | null; perHour: number | null }
// square = census 2022, the square kilometre around the place. town.source = key of the source.
export interface People {
  square: { age: number | null; under18: number | null; over65: number | null; year: number } | null;
  town: { name: string; level: 'neighborhood' | 'town' | 'district'; income: number | null; median: number | null; incomeYear: number | null; source: string } | null;
}
export interface Place {
  inside: boolean; district: { id: string; name: string; state: string } | null; zones: Zone[];
  score: Omit<Parts, 'price'>;
  near: Partial<Record<PlaceKind, Near[]>>; flood: { kind: 'legal' | 'planned' | 'risk'; name: string | null }[];
  noise: { kind: 'road' | 'rail'; level: number }[]; // 55 = 55-59 dB(A), only main roads and railways
  people?: People | null;
}

// Asked live from the official services. nosource = this state has no open data.
type Status = 'ok' | 'none' | 'nosource' | 'failed';
export interface Plan { name: string; date: string; pdf: string; reason: string; draft: boolean }
export interface Water { status: Status; source: string; kind: 'depth' | 'level' | 'soil'; value: string; risk: 'high' | 'check' | 'low'; date: string }
export interface Ground { state: string; plans: { status: Status; source: string; items: Plan[] }; water: Water }
export interface History { state: string; status: Status; source: string; street: string; plotSize: number | null; years: { year: number; value: number }[] }

async function call<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    // A file is sent as it is, everything else as JSON.
    method, signal, headers: body ? { 'Content-Type': body instanceof Blob ? 'application/zip' : 'application/json' } : undefined,
    body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => null);
    throw new Error(problem?.error ? serverText(problem.error) : t('Server answered {status}', { status: res.status }));
  }
  return res.status === 202 || res.status === 204 ? (undefined as T) : res.json();
}

export interface Login { users: { name: string; admin: boolean }[]; me: { name: string; admin: boolean; settings?: Record<string, unknown> | null } | null }
export const getLogin = () => call<Login>('/api/login');
export const sendLogin = (name: string, password: string) => call<Login>('/api/login', 'POST', { name, password });
export const addUser = (name: string, password: string) => call<Login>('/api/users', 'POST', { name, password });
export const logout = () => call<void>('/api/logout', 'POST');
export const saveSettings = (settings: object) => call<void>('/api/settings', 'PUT', settings);
export const getState = () => call<AppState>('/api/state');
export const getDistricts = (version: string) => call<Districts>(`/api/districts?v=${encodeURIComponent(version)}`);
export const getPlace = (lng: number, lat: number, near?: number) => call<Place>(`/api/at?lng=${lng}&lat=${lat}${near ? `&near=${near}` : ''}`);

// Ways: by public transport (own server), by car, bicycle and on foot (outside service).
export interface Spot { lng: number; lat: number }
export interface Leg { line: string; mode: string; color: string; from: string; to: string; depart: string; arrive: string; minutes: number; path: [number, number][] } // line '' = walk
export interface Trip { minutes: number; depart: string; arrive: string; changes: number; choices: number; legs: Leg[] }
export type Way = Trip & { starts?: string[] }; // starts = example departures with the same lines
// ways: only with one target
export interface Travel { day: string; ways?: Way[]; answers: { metres: number; walk: number; trip: Trip | null }[] } // day '' = no timetable yet
export type RoadMode = 'car' | 'bike' | 'foot';
export interface Road { status: 'ok' | 'none' | 'failed'; minutes: number; metres: number; path: [number, number][] }
export interface Result { name: string; kind: PlaceKind | 'area'; near: string | null; lng: number; lat: number }
const spot = ({ lng, lat }: Spot) => ({ lng, lat }); // the server accepts no other fields
export const getTravel = (from: Spot, targets: Spot[], signal: AbortSignal) => call<Travel>('/api/travel', 'POST', { from: spot(from), targets: targets.map(spot) }, signal);
export const getRoad = (mode: RoadMode, from: Spot, targets: Spot[], signal: AbortSignal) => call<Road[]>('/api/road', 'POST', { mode, from: spot(from), targets: targets.map(spot) }, signal);
export interface AroundPlace { name: string | null; distance: number; walk: number; modes: string | null; lines: string | null; perHour: number | null; lng: number; lat: number }
export interface Around {
  inside: boolean; minutes: number; metres: number; // metres = radius in a straight line
  lines: { line: string; mode: string | null; color: string | null; stop: string; walk: number }[];
  places: Partial<Record<PlaceKind, AroundPlace[]>>;
}
export const getAround = (lng: number, lat: number, minutes: number, signal: AbortSignal) => call<Around>(`/api/around?lng=${lng}&lat=${lat}&minutes=${minutes}`, 'GET', undefined, signal);
export const searchPlaces = (text: string, signal: AbortSignal) => call<Result[]>(`/api/search?q=${encodeURIComponent(text)}`, 'GET', undefined, signal);
export const getGround = (lng: number, lat: number, signal: AbortSignal) => call<Ground>(`/api/ground?lng=${lng}&lat=${lat}`, 'GET', undefined, signal);
export const getHistory = (lng: number, lat: number, signal: AbortSignal) => call<History>(`/api/history?lng=${lng}&lat=${lat}`, 'GET', undefined, signal);
export const saveArea = (area: { label: string; districts?: string[]; line?: [number, number][]; add?: boolean }) => call<AppState>('/api/admin/area', 'PUT', area);
export const saveValues = (values: Values) => call<AppState>('/api/admin/values', 'PUT', values);
export const collectNow = (source: string) => call<void>(`/api/admin/collect/${source}`, 'POST');
export const setAdmin = (name: string, admin: boolean) => call<Login>('/api/admin/users', 'PUT', { name, admin });

// kind is the id of a section of the directory; old entries have "builder" or "bank".
export interface CompanyInput { name: string; kind: string; area: string; price: number | null; included: string; status: string; link: string; note: string }
export interface Company extends CompanyInput { id: number; by: string | null; mine: boolean; updatedAt: string }
// The directory of companies and the "do it yourself" guide (internal/directory).
export interface Text { en: string; fa: string }
export interface DirectorySource { id: string; name: string; date: string; url: string; about: Text } // date = year-month
export interface Section { id: string; builds: boolean; title: Text; de: string; about: Text; save: Text; sources: string[] | null; lists: { title: Text; url: string }[] | null }
// Exactly one of mark, stars, points and grade is set. used false = too few reviews.
export interface Review { source: string; mark?: 'very good' | 'good' | 'award' | 'tested'; stars?: number; count?: number; points?: number; grade?: number; used: boolean }
export interface DirectoryCompany {
  id: string; section: string; name: string; place: string; area: 'hamburg' | 'germany' | 'ask'; link: string; own: boolean;
  price: { from: number; to: number | null; source: string } | null; level: { value: number; source: string } | null; cost: Text | null;
  reviews: Review[] | null; pros: Text[]; cons: Text[]; rating: { total: number; reviews: number; price: number | null } | null;
}
export interface Range { from: number; to: number }
export interface Work {
  id: string; section: string; level: 1 | 2 | 3; de: string; title: Text; why: Text; save: Range | null; hours: Range | null; guess: boolean; perHour: number;
  pro: Text | null; half: Text | null; steps: Text[] | null; tools: Text | null; watch: Text | null; agree: Text | null; sources: string[] | null;
}
export interface Directory { checked: string; sources: DirectorySource[]; sections: Section[]; companies: DirectoryCompany[]; works: Work[] }
export const getDirectory = () => call<Directory>('/api/directory');

export const getCompanies = () => call<Company[]>('/api/companies');
export const saveCompany = (data: CompanyInput, id?: number) => call<void>(id ? `/api/companies/${id}` : '/api/companies', id ? 'PUT' : 'POST', data);
export const deleteCompany = (id: number) => call<void>(`/api/companies/${id}`, 'DELETE');

export interface NoteInput { title: string; body: string; published: boolean }
export interface Note extends NoteInput { id: number; by: string | null; mine: boolean; canDelete: boolean; updatedAt: string }
export const getNotes = () => call<Note[]>('/api/notes');
export const saveNote = (data: NoteInput, id?: number) => call<void>(id ? `/api/notes/${id}` : '/api/notes', id ? 'PUT' : 'POST', data);
export const deleteNote = (id: number) => call<void>(`/api/notes/${id}`, 'DELETE');

export type Vote = 'yes' | 'maybe' | 'no';
export interface PlotInput { address: string; price: number; size: number; link: string; note: string; lng: number | null; lat: number | null }
export type PlotStatus = 'found' | 'called' | 'visited' | 'offer' | 'rejected';
export interface PlotStep { status: PlotStatus; nextStep: string; nextDate: string | null } // nextDate = YYYY-MM-DD
export interface Plot extends PlotInput, PlotStep {
  id: number; by: string | null; mine: boolean; createdAt: string; state: string | null; landValue: number | null; zoneName: string | null; refDate: string | null;
  score: Parts; flood: ('legal' | 'planned' | 'risk')[]; votes: Record<string, Vote>;
}
export const getPlots = () => call<Plot[]>('/api/plots');
export const savePlot = (data: PlotInput, id?: number) => call<void>(id ? `/api/plots/${id}` : '/api/plots', id ? 'PUT' : 'POST', data);
export const deletePlot = (id: number) => call<void>(`/api/plots/${id}`, 'DELETE');
export const votePlot = (id: number, vote: Vote) => call<void>(`/api/plots/${id}/vote`, 'PUT', { vote });
export const saveStep = (id: number, { status, nextStep, nextDate }: PlotStep) => call<void>(`/api/plots/${id}/step`, 'PUT', { status, nextStep, nextDate });

// Pages where plots are offered. name '' = a town page of the app (LAND in lib/sources.ts).
export interface SearchPage { id: number; url: string; name: string; mine: boolean; checkedAt: string | null; checkedBy: string | null; offers: number | null; note: string | null }
export const getSearches = () => call<SearchPage[]>('/api/searches');
export const addSearch = (name: string, url: string) => call<void>('/api/searches', 'POST', { name, url });
export const deleteSearch = (id: number) => call<void>(`/api/searches/${id}`, 'DELETE');
export const checkSearch = (url: string, offers: number, note: string) => call<void>('/api/searches/check', 'PUT', { url, offers, note });

export interface Title { de: string; en: string; fa: string }
export interface Chapter { id: string; title: Title; keys: string; sources: { title: string; url: string }[]; text: { en: string; fa: string } }
export interface Book { checked: string; parts: { title: Title; chapters: Chapter[] }[]; words: Title[] }
export const getBook = () => call<{ book: Book; ai: boolean; changedAt: string | null }>('/api/book'); // changedAt null = the book of the app
export interface BookResult { chapters: number; words: number; warnings: string[] }
export const uploadBook = (file: File) => call<BookResult>('/api/admin/book', 'PUT', file);
export const originalBook = () => call<void>('/api/admin/book', 'DELETE');
export interface Message { role: 'user' | 'assistant'; content: string }
export const ask = (messages: Message[]) => call<{ answer: string }>('/api/ask', 'POST', { messages }).then(r => r.answer);

// minutes = public transport to the destination, only after a wish with a destination.
export interface AdvicePlace { lng: number; lat: number; score: number; place: Place; minutes?: number }
export interface Advice { checked: number; median: number | null; places: AdvicePlace[]; noPrice: AdvicePlace[] }
export const getAdvice = (question: { line: [number, number][]; priorities: Criterion[]; maxValues: Record<string, number>; avoidFlood: boolean }) => call<Advice>('/api/advice', 'POST', question);

// Describe a place: the AI only makes filters (Wish), the search itself uses no AI.
// The server accepts no other fields than these.
export type AiName = 'local' | 'claude';
// local and claude = this user can use it now. keyEnd = last 4 letters of the own API key, "" = no key.
// helper only for the admin: the Claude Code login on this computer is connected.
export interface Ai { local: boolean; localName: string; claude: boolean; keyEnd: string; helper?: boolean }
export type NearKind = 'station' | 'supermarket' | 'school' | 'kindergarten' | 'culture';
export interface Region { kind: 'district' | 'town' | 'part' | 'around'; name: string; town: string; lng: number; lat: number }
export interface Wish {
  maxValue: number | null; minValue: number | null; importance: number[]; avoidFlood: boolean; // importance 0-3, price, transport, shops, culture, quiet
  near: { kind: NearKind; minutes: number }[]; travel: { name: string; lng: number; lat: number; minutes: number } | null; region: Region | null;
}
export interface Reading { wish: Wish; regions: Region[]; unsure: string[]; left: string[] }
export interface WebItem { title: string; url: string; place: string; summary: string; date: string | null }
export interface WebFound { items: WebItem[]; searchedAt: string }
export const getAi = () => call<Ai>('/api/ai');
export const saveKey = (key: string) => call<void>('/api/ai/key', 'PUT', { key });
export const deleteKey = () => call<void>('/api/ai/key', 'DELETE');
export const readWish = (text: string, ai: AiName, signal: AbortSignal) => call<Reading>('/api/ai/wish', 'POST', { text, ai }, signal);
export const findPlaces = (wish: Wish, priorities: Criterion[], signal: AbortSignal) => call<Advice & { priorities: Criterion[] }>('/api/find', 'POST', { wish, priorities }, signal);
export const searchWeb = (places: string[], language: 'en' | 'fa', signal: AbortSignal) => call<WebFound>('/api/ai/web', 'POST', { places, language }, signal);
