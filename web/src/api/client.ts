import type { Parts } from '../lib/score';
import { serverText, t } from '../lib/i18n';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { Values } from '../lib/calc';

export interface Source {
  key: string; kind: 'land' | 'transport' | 'places' | 'flood' | 'noise'; state: string; title: string; attribution: string;
  status: 'none' | 'running' | 'ok' | 'failed'; message: string; zones: number;
  lastOk: string | null; finishedAt: string | null; inArea: boolean;
}
export interface AppState {
  version: string; // changes when the map has new data
  area: { label: string; geometry: MultiPolygon; bounds: [number, number, number, number]; updatedAt: string };
  sources: Source[]; missingStates: string[]; values: Values | null;
}
export interface DistrictProps { id: string; name: string; state: string; value: number | null; active: boolean }
export type Districts = FeatureCollection<MultiPolygon | Polygon, DistrictProps>;
export interface Zone {
  id: string; source: string; state: string; name: string | null; municipality: string | null; value: number;
  kind: 'house' | 'flat' | 'other'; use: string | null; plotSize: number | null; refDate: string | null; priceScore: number | null;
}
export type PlaceKind = 'station' | 'bus' | 'supermarket' | 'kindergarten' | 'school' | 'culture';
export interface Near { name: string | null; distance: number; modes: string | null; lines: string | null; perHour: number | null }
export interface Place {
  inside: boolean; district: { id: string; name: string; state: string } | null; zones: Zone[];
  score: Omit<Parts, 'price'>;
  near: Partial<Record<PlaceKind, Near[]>>; flood: { kind: 'legal' | 'planned' | 'risk'; name: string | null }[];
  noise: { kind: 'road' | 'rail'; level: number }[]; // 55 = 55-59 dB(A), only main roads and railways
}

// Asked live from the official services. nosource = this state has no open data.
type Status = 'ok' | 'none' | 'nosource' | 'failed';
export interface Plan { name: string; date: string; pdf: string; reason: string; draft: boolean }
export interface Water { status: Status; source: string; kind: 'depth' | 'level' | 'soil'; value: string; risk: 'high' | 'check' | 'low'; date: string }
export interface Ground { state: string; plans: { status: Status; source: string; items: Plan[] }; water: Water }
export interface History { state: string; status: Status; source: string; street: string; plotSize: number | null; years: { year: number; value: number }[] }

async function call<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method, signal, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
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
export const getPlace = (lng: number, lat: number) => call<Place>(`/api/at?lng=${lng}&lat=${lat}`);
export const getGround = (lng: number, lat: number, signal: AbortSignal) => call<Ground>(`/api/ground?lng=${lng}&lat=${lat}`, 'GET', undefined, signal);
export const getHistory = (lng: number, lat: number, signal: AbortSignal) => call<History>(`/api/history?lng=${lng}&lat=${lat}`, 'GET', undefined, signal);
export const saveArea = (area: { label: string; districts?: string[]; line?: [number, number][]; add?: boolean }) => call<AppState>('/api/admin/area', 'PUT', area);
export const saveValues = (values: Values) => call<AppState>('/api/admin/values', 'PUT', values);
export const collectNow = (source: string) => call<void>(`/api/admin/collect/${source}`, 'POST');
export const setAdmin = (name: string, admin: boolean) => call<Login>('/api/admin/users', 'PUT', { name, admin });

export interface CompanyInput { name: string; kind: 'builder' | 'bank'; area: string; price: number | null; included: string; status: string; link: string; note: string }
export interface Company extends CompanyInput { id: number; by: string | null; mine: boolean; updatedAt: string }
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
export interface Plot extends PlotInput {
  id: number; by: string | null; mine: boolean; createdAt: string; state: string | null; landValue: number | null; zoneName: string | null; refDate: string | null;
  score: Parts; flood: ('legal' | 'planned' | 'risk')[]; votes: Record<string, Vote>;
}
export const getPlots = () => call<Plot[]>('/api/plots');
export const savePlot = (data: PlotInput, id?: number) => call<void>(id ? `/api/plots/${id}` : '/api/plots', id ? 'PUT' : 'POST', data);
export const deletePlot = (id: number) => call<void>(`/api/plots/${id}`, 'DELETE');
export const votePlot = (id: number, vote: Vote) => call<void>(`/api/plots/${id}/vote`, 'PUT', { vote });

export interface Title { de: string; en: string; fa: string }
export interface Chapter { id: string; title: Title; keys: string; sources: { title: string; url: string }[]; text: { en: string; fa: string } }
export interface Book { checked: string; parts: { title: Title; chapters: Chapter[] }[]; words: Title[] }
export const getBook = () => call<{ book: Book; ai: boolean }>('/api/book');
export interface Message { role: 'user' | 'assistant'; content: string }
export const ask = (messages: Message[]) => call<{ answer: string }>('/api/ask', 'POST', { messages }).then(r => r.answer);

export interface AdvicePlace { lng: number; lat: number; score: number; place: Place }
export interface Advice { checked: number; median: number | null; places: AdvicePlace[]; noPrice: AdvicePlace[] }
export const getAdvice = (question: { line: [number, number][]; weights: number[]; maxValues: Record<string, number>; avoidFlood: boolean }) => call<Advice>('/api/advice', 'POST', question);
