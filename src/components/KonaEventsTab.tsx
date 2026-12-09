import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays, List, ExternalLink } from 'lucide-react';

const SHEET_ID = '13K_MciyhELB4xdisgnDB1mzIAGaI-6ZwKjNkeoBUvEc';

const STATUS_COLORS: Record<string, string> = {
  '申込前': 'bg-[#fff3c4]',
  '受付中': 'bg-[#d7edd3]',
  '受付中(締切3日以内)': 'bg-[#f5cccc]',
  '受付終了': 'bg-[#d9d9d9]',
  '開催終了': 'bg-[#e6dff0]',
  '日程未定': 'bg-[#fde3c8]',
  '不明': 'bg-[#d7dee8]',
};

type GvizCell = { v?: unknown; f?: string | null } | null;
type GvizRow = { c?: (GvizCell)[] };
type GvizTable = { rows?: GvizRow[] };

interface Phase {
  label: string;
  date: Date | null;
  time: string;
  venue: string;
  start: Date | null;
  deadline: Date | null;
  status: string;
  url: string;
  note: string;
}

export interface KonaEvent {
  name: string;
  phases: Phase[];
  date: Date | null;
  endDate: Date | null;
  firstDeadline: Date | null;
  time: string;
  venue: string;
  url: string;
  note: string;
  status: string;
}

function cellVal(row: GvizRow, i: number): string {
  const cell = (row.c || [])[i];
  if (!cell) return '';
  if (cell.f != null) return cell.f;
  if (cell.v != null) return String(cell.v);
  return '';
}

function parseDateStr(s: string): Date | null {
  if (!s) return null;
  const m = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

function cellDate(cell: GvizCell): Date | null {
  if (!cell) return null;
  const v = cell.v;
  if (typeof v === 'string') {
    const m = v.match(/^Date\((\d+),(\d+),(\d+)/);
    if (m) return new Date(+m[1], +m[2], +m[3]);
  }
  const s = cell.f != null ? String(cell.f) : typeof v === 'string' ? v : '';
  return parseDateStr(s);
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
function fmtDate(d: Date | null): string {
  if (!d) return '';
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`;
}
function fmtRange(ev: KonaEvent): string {
  if (!ev.date) return '未定';
  let s = fmtDate(ev.date);
  if (ev.endDate && ev.endDate > ev.date) {
    const e = ev.endDate;
    const tail =
      e.getFullYear() === ev.date.getFullYear()
        ? `${e.getMonth() + 1}/${e.getDate()}（${WEEK[e.getDay()]}）`
        : fmtDate(e);
    s += ` 〜 ${tail}`;
  }
  return s;
}
function dateKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function todayStart(): Date {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}
function daysUntil(d: Date): number {
  return Math.round((d.getTime() - todayStart().getTime()) / 86400000);
}

function fallbackEventDate(p: Phase): Date | null {
  const ms = p.time.match(/(\d{1,2})\/(\d{1,2})/g);
  if (!ms || !ms.length) return null;
  const first = ms[0].match(/(\d{1,2})\/(\d{1,2})/);
  if (!first) return null;
  const mo = +first[1];
  const da = +first[2];
  const base = p.deadline || p.start;
  let yr: number;
  if (base) {
    yr = base.getFullYear();
    if (mo < base.getMonth() + 1 && base.getMonth() >= 9) yr += 1;
  } else {
    yr = new Date().getFullYear();
    if (mo < new Date().getMonth() + 1) yr += 1;
  }
  return new Date(yr, mo - 1, da);
}

function parseDateRange(s: string): { start: Date; end: Date } | null {
  if (!s) return null;
  const m = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!m) return null;
  const start = new Date(+m[1], +m[2] - 1, +m[3]);
  let end = start;
  const rest = s.slice((m.index ?? 0) + m[0].length);
  const m2 = rest.match(/〜\s*(?:(\d{4})[/-])?(\d{1,2})[/-](\d{1,2})/);
  if (m2) {
    let ey = m2[1] ? +m2[1] : start.getFullYear();
    if (!m2[1] && +m2[2] < start.getMonth() + 1) ey += 1;
    end = new Date(ey, +m2[2] - 1, +m2[3]);
  }
  return { start, end };
}

function buildWbsMap(table: GvizTable): Record<string, { start: Date; end: Date }> {
  const map: Record<string, { start: Date; end: Date }> = {};
  (table.rows || []).forEach((r) => {
    const name = cellVal(r, 0).trim();
    if (!name || map[name]) return;
    const rng = parseDateRange(cellVal(r, 4));
    if (rng) map[name] = rng;
  });
  return map;
}

function buildEvents(table: GvizTable, wbs: Record<string, { start: Date; end: Date }>): KonaEvent[] {
  const events: KonaEvent[] = [];
  let cur: KonaEvent | null = null;
  (table.rows || []).forEach((r) => {
    const name = cellVal(r, 0).trim();
    if (name) {
      cur = {
        name,
        phases: [],
        date: null,
        endDate: null,
        firstDeadline: null,
        time: '',
        venue: '',
        url: '',
        note: '',
        status: '',
      };
      events.push(cur);
    }
    if (!cur) return;
    const c = r.c || [];
    const phase: Phase = {
      label: cellVal(r, 1).trim(),
      date: cellDate(c[2]),
      time: cellVal(r, 3).trim(),
      venue: cellVal(r, 4).trim(),
      start: cellDate(c[5]),
      deadline: cellDate(c[6]),
      status: cellVal(r, 7).trim(),
      url: cellVal(r, 8).trim(),
      note: cellVal(r, 9).trim(),
    };
    cur.phases.push(phase);
    if (phase.time && !cur.time) cur.time = phase.time;
    if (phase.venue && !cur.venue) cur.venue = phase.venue;
    if (phase.url && !cur.url) cur.url = phase.url;
    if (phase.note && !cur.note) cur.note = phase.note;
    if (phase.status && !cur.status) cur.status = phase.status;
  });
  events.forEach((ev) => {
    let d: Date | null = null;
    for (const p of ev.phases) {
      if (p.date) {
        d = p.date;
        break;
      }
    }
    if (!d) {
      for (const p of ev.phases) {
        const fb = fallbackEventDate(p);
        if (fb) {
          d = fb;
          break;
        }
      }
    }
    ev.date = d;
    const wr = wbs[ev.name];
    if (wr) {
      if (!ev.date) ev.date = wr.start;
      if (ev.date && wr.end > ev.date && wr.start <= ev.date) ev.endDate = wr.end;
    }
    let dl: Date | null = null;
    ev.phases.forEach((p) => {
      if (p.deadline && (!dl || p.deadline < dl)) dl = p.deadline;
    });
    ev.firstDeadline = dl;
  });
  events.sort((a, b) => {
    if (a.date && b.date) return a.date.getTime() - b.date.getTime();
    if (a.date) return -1;
    if (b.date) return 1;
    if (a.firstDeadline && b.firstDeadline) return a.firstDeadline.getTime() - b.firstDeadline.getTime();
    if (a.firstDeadline) return -1;
    if (b.firstDeadline) return 1;
    return 0;
  });
  return events;
}

function phasePeriod(p: Phase): string {
  let s = '';
  if (p.start) s += fmtDate(p.start);
  if (p.start && p.deadline) s += ' 〜 ';
  if (p.deadline) s += fmtDate(p.deadline);
  return s || '期間未定';
}

function StatusChip({ status }: { status: string }) {
  if (!status) return null;
  return (
    <span
      className={`inline-block text-[11px] px-2 py-0.5 rounded-full border border-black/10 text-black whitespace-nowrap ${
        STATUS_COLORS[status] || 'bg-slate-100'
      }`}
    >
      {status}
    </span>
  );
}

interface Mark {
  kind: 'ev' | 'dl' | 'st';
  ev: KonaEvent;
  phase: Phase | null;
}

const KIND_LABEL: Record<Mark['kind'], string> = {
  ev: '開催日',
  dl: '申込締切',
  st: '申込開始',
};
const KIND_TAG_CLASS: Record<Mark['kind'], string> = {
  ev: 'bg-[#fbd9ae]',
  dl: 'bg-[#f5cccc]',
  st: 'bg-[#cdeacb]',
};
const KIND_CELL_CLASS: Record<Mark['kind'], string> = {
  ev: 'bg-[#f6bd85] border-[#e89b4e]',
  dl: 'bg-[#f2a0a0] border-[#d9534f]',
  st: 'bg-[#a9dcb0] border-[#57a773]',
};
const KIND_CARD_CLASS: Record<Mark['kind'], string> = {
  ev: 'border-l-[#e89b4e] bg-[#fff8ef]',
  dl: 'border-l-[#d9534f] bg-[#fdf1f1]',
  st: 'border-l-[#57a773] bg-[#f2f9f2]',
};

function KindTag({ kind }: { kind: Mark['kind'] }) {
  return (
    <span
      className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border border-black/10 text-black whitespace-nowrap ${KIND_TAG_CLASS[kind]}`}
    >
      {KIND_LABEL[kind]}
    </span>
  );
}

export function KonaEventsTab({ onCreateManaged }: { onCreateManaged?: (ev: KonaEvent) => void }) {
  const [events, setEvents] = useState<KonaEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<'list' | 'cal'>('list');
  const [cursor, setCursor] = useState(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let mainTable: GvizTable | null = null;
    let cancelled = false;

    const loadSheet = (name: string, onErr: () => void) => {
      const sc = document.createElement('script');
      sc.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(name)}`;
      sc.onerror = onErr;
      document.body.appendChild(sc);
    };

    const finish = (table: GvizTable, wbs: Record<string, { start: Date; end: Date }>) => {
      if (cancelled) return;
      try {
        setEvents(buildEvents(table, wbs));
      } catch (e) {
        setError(`読み込みに失敗しました：${e instanceof Error ? e.message : '不明なエラー'}`);
      } finally {
        setLoading(false);
      }
    };

    const g = window as unknown as { google?: { visualization?: { Query?: { setResponse?: (r: { table?: GvizTable }) => void } } } };
    g.google = g.google || {};
    g.google.visualization = g.google.visualization || {};
    g.google.visualization.Query = g.google.visualization.Query || {};
    g.google.visualization.Query.setResponse = (resp: { table?: GvizTable }) => {
      if (cancelled) return;
      if (!resp || !resp.table) {
        if (!mainTable) {
          setError('読み込みに失敗しました：データ形式が不正です');
          setLoading(false);
        } else {
          finish(mainTable, {});
        }
        return;
      }
      if (!mainTable) {
        mainTable = resp.table;
        loadSheet('WBS', () => finish(mainTable as GvizTable, {}));
        return;
      }
      finish(mainTable, buildWbsMap(resp.table));
    };

    loadSheet('イベント一覧', () => {
      if (cancelled) return;
      setError('スプレッドシートを読み込めませんでした。共有設定（リンクを知っている全員が閲覧可）をご確認ください。');
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const nextDeadline = useMemo(() => {
    let best: { ev: KonaEvent; phase: Phase; deadline: Date } | null = null;
    for (const ev of events) {
      for (const p of ev.phases) {
        if (!p.deadline) continue;
        if (p.status === '受付終了' || p.status === '開催終了') continue;
        if (daysUntil(p.deadline) < 0) continue;
        if (!best || p.deadline < best.deadline) best = { ev, phase: p, deadline: p.deadline };
      }
    }
    return best;
  }, [events]);

  const marks = useMemo(() => {
    const map = new Map<string, Mark[]>();
    const add = (d: Date | null, item: Mark) => {
      if (!d) return;
      const k = dateKey(d);
      map.set(k, [...(map.get(k) || []), item]);
    };
    events.forEach((ev) => {
      if (ev.date) {
        const last = ev.endDate && ev.endDate > ev.date ? ev.endDate : ev.date;
        const cur = new Date(ev.date.getFullYear(), ev.date.getMonth(), ev.date.getDate());
        while (cur <= last) {
          add(cur, { kind: 'ev', ev, phase: null });
          cur.setDate(cur.getDate() + 1);
        }
      }
      ev.phases.forEach((p) => {
        add(p.start, { kind: 'st', ev, phase: p });
        add(p.deadline, { kind: 'dl', ev, phase: p });
      });
    });
    return map;
  }, [events]);

  const calDays = useMemo(() => {
    const y = cursor.getFullYear();
    const mo = cursor.getMonth();
    const firstDay = new Date(y, mo, 1).getDay();
    const total = new Date(y, mo + 1, 0).getDate();
    const prevTotal = new Date(y, mo, 0).getDate();
    const days: { date: Date; inMonth: boolean }[] = [];
    for (let i = firstDay - 1; i >= 0; i--) {
      days.push({ date: new Date(y, mo - 1, prevTotal - i), inMonth: false });
    }
    for (let i = 1; i <= total; i++) {
      days.push({ date: new Date(y, mo, i), inMonth: true });
    }
    const rem = 42 - days.length;
    for (let i = 1; i <= rem; i++) {
      days.push({ date: new Date(y, mo + 1, i), inMonth: false });
    }
    return days;
  }, [cursor]);

  const todayKey = dateKey(todayStart());
  const selectedItems = selectedKey ? marks.get(selectedKey) || [] : [];
  return (
    <div className="space-y-3">
      <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 space-y-1">
        <h2 className="text-base font-bold text-slate-900">こなイベ管理</h2>
        <div className="flex gap-2 pt-2">
          <button
            onClick={() => setView('list')}
            className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              view === 'list' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <List className="w-3.5 h-3.5" /> リスト
          </button>
          <button
            onClick={() => setView('cal')}
            className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              view === 'cal' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" /> カレンダー
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-3xl p-8 text-center text-xs text-slate-400 border border-slate-200/80">
          読み込み中…
        </div>
      ) : error ? (
        <div className="bg-rose-50 rounded-3xl p-4 text-xs text-rose-700 border border-rose-200">{error}</div>
      ) : view === 'list' ? (
        <>
          {nextDeadline && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-3xl p-4 space-y-1">
              <p className="text-[11px] font-bold text-amber-800">次の申込締切</p>
              <p className="text-sm font-bold text-slate-900">{nextDeadline.ev.name}</p>
              <p className="text-xs text-slate-500">
                {nextDeadline.phase.label} ／ 締切 {fmtDate(nextDeadline.deadline)}
              </p>
              <p className="text-sm font-bold text-rose-600">
                {daysUntil(nextDeadline.deadline) === 0
                  ? '今日が締切！'
                  : `あと ${daysUntil(nextDeadline.deadline)} 日`}
              </p>
            </div>
          )}
          {events.map((ev) => (
            <div key={ev.name} className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 space-y-2">
              <h3 className="font-bold text-sm text-slate-900 leading-snug">{ev.name}</h3>
              <p className="text-xs text-slate-700">
                開催日：{fmtRange(ev)}
                {ev.time ? ` ／ ${ev.time}` : ''}
              </p>
              {ev.venue && <p className="text-xs text-slate-500">会場：{ev.venue}</p>}
              <div>
                <StatusChip status={ev.status} />
              </div>
              <div className="border-t border-dashed border-slate-200 pt-2 space-y-1.5">
                {ev.phases.map((p, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className="font-semibold text-slate-800">{p.label || '申込'}</span>
                    <span className="text-slate-600">{phasePeriod(p)}</span>
                    <StatusChip status={p.status} />
                  </div>
                ))}
              </div>
              {ev.url && (
                <a
                  href={ev.url}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 break-all"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  {ev.url}
                </a>
              )}
              {ev.note && <p className="text-[11px] text-slate-500 leading-relaxed break-words">{ev.note}</p>}
              {onCreateManaged && (
                <button
                  onClick={() => onCreateManaged(ev)}
                  className="w-full py-2 bg-emerald-600 active:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
                >
                  管理イベントを作成
                </button>
              )}
            </div>
          ))}
          {events.length === 0 && (
            <div className="bg-white rounded-3xl p-8 text-center text-xs text-slate-400 border border-slate-200/80">
              イベントがありません
            </div>
          )}
        </>
      ) : (
        <>
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {cursor.getFullYear()}年 {cursor.getMonth() + 1}月
              </h2>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
                  className="p-1.5 text-slate-400 hover:text-slate-600 active:bg-slate-100 rounded-xl cursor-pointer"
                  aria-label="前月"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    const t = new Date();
                    setCursor(new Date(t.getFullYear(), t.getMonth(), 1));
                  }}
                  className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-lg"
                >
                  今日
                </button>
                <button
                  onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
                  className="p-1.5 text-slate-400 hover:text-slate-600 active:bg-slate-100 rounded-xl cursor-pointer"
                  aria-label="翌月"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3 px-1 text-[10px] font-bold text-slate-500">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-[#f6bd85] border border-[#e89b4e]" />
                開催日
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-[#a9dcb0] border border-[#57a773]" />
                申込開始
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-[#f2a0a0] border border-[#d9534f]" />
                申込締切
              </span>
              <span>日付を押すと詳細が出ます</span>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] font-bold text-slate-400 border-b border-slate-100 pb-1.5">
              <span className="text-rose-500">日</span>
              <span>月</span>
              <span>火</span>
              <span>水</span>
              <span>木</span>
              <span>金</span>
              <span className="text-blue-500">土</span>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calDays.map((day, idx) => {
                const k = dateKey(day.date);
                const items = marks.get(k) || [];
                const isToday = k === todayKey;
                const isSel = k === selectedKey;
                return (
                  <button
                    key={idx}
                    onClick={() => setSelectedKey(k)}
                    className={`h-[76px] p-1 rounded-xl border flex flex-col items-start text-left overflow-hidden cursor-pointer transition ${
                      isSel
                        ? 'ring-2 ring-indigo-500 border-indigo-500'
                        : day.inMonth
                          ? isToday
                            ? 'bg-indigo-50/40 border-indigo-200'
                            : 'bg-white border-slate-100'
                          : 'bg-slate-50/60 border-transparent'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-bold px-1 rounded-md shrink-0 ${
                        isToday ? 'bg-indigo-600 text-white' : day.inMonth ? 'text-slate-700' : 'text-slate-300'
                      }`}
                    >
                      {day.date.getDate()}
                    </span>
                    <span className="flex flex-col gap-0.5 mt-0.5 w-full min-w-0">
                      {items.slice(0, 3).map((it, i) => (
                        <span
                          key={i}
                          title={
                            it.kind === 'ev'
                              ? it.ev.name
                              : it.kind === 'dl'
                                ? `締切：${it.phase?.label || ''}`
                                : `開始：${it.phase?.label || ''}`
                          }
                          className={`block w-full truncate text-[9px] font-bold px-1 py-px rounded border text-slate-800 ${KIND_CELL_CLASS[it.kind]}`}
                        >
                          {it.kind === 'ev'
                            ? it.ev.name
                            : it.kind === 'dl'
                              ? `締切：${it.phase?.label || ''}`
                              : `開始：${it.phase?.label || ''}`}
                        </span>
                      ))}
                      {items.length > 3 && (
                        <span className="text-[9px] text-slate-400">+{items.length - 3}件</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedKey && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-600 px-1">
                {selectedKey.replace(/-/g, '/')} の開催・締切・開始
              </p>
              {selectedItems.length === 0 ? (
                <div className="bg-white rounded-3xl p-4 text-xs text-slate-400 border border-slate-200/80">
                  この日の開催・締切・開始はありません。
                </div>
              ) : (
                selectedItems.map((it, idx) => {
                  const ev = it.ev;
                  const p = it.phase;
                  return (
                    <div
                      key={idx}
                      className={`rounded-3xl p-4 shadow-sm border border-slate-200/80 border-l-4 space-y-2 ${KIND_CARD_CLASS[it.kind]}`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <KindTag kind={it.kind} />
                        {p && it.kind !== 'ev' && (
                          <span className="text-[11px] font-bold text-slate-600">{p.label || '申込'}</span>
                        )}
                        {it.kind === 'ev' ? (
                          <StatusChip status={ev.status} />
                        ) : (
                          p && <StatusChip status={p.status} />
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-slate-900 leading-snug">{ev.name}</h3>
                      {it.kind === 'ev' && (
                        <>
                          <p className="text-xs text-slate-700">
                            開催日：{fmtRange(ev)}
                            {ev.time ? ` ／ ${ev.time}` : ''}
                          </p>
                          {ev.venue && <p className="text-xs text-slate-500">会場：{ev.venue}</p>}
                        </>
                      )}
                      {it.kind === 'dl' && p && p.deadline && (
                        <p className="text-xs text-slate-700">
                          {p.label || '申込'}の締切：{fmtDate(p.deadline)}
                          <span className="font-bold text-rose-600 ml-1">
                            {daysUntil(p.deadline) === 0
                              ? '今日が締切！'
                              : daysUntil(p.deadline) > 0
                                ? `あと ${daysUntil(p.deadline)} 日`
                                : '締切済み'}
                          </span>
                        </p>
                      )}
                      {it.kind === 'st' && p && p.start && (
                        <p className="text-xs text-slate-700">
                          {p.label || '申込'}の開始：{fmtDate(p.start)}
                          {daysUntil(p.start) === 0 && (
                            <span className="font-bold text-emerald-600 ml-1">今日から開始！</span>
                          )}
                          {daysUntil(p.start) > 0 && (
                            <span className="font-bold text-emerald-600 ml-1">あと {daysUntil(p.start)} 日</span>
                          )}
                        </p>
                      )}
                      {it.kind !== 'ev' && (
                        <p className="text-[11px] text-slate-500">
                          開催日：{fmtRange(ev)}
                          {ev.venue ? ` ／ ${ev.venue}` : ''}
                        </p>
                      )}
                      {ev.url && (
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener"
                          className="inline-flex items-center gap-1 text-[11px] text-indigo-600 break-all"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          {ev.url}
                        </a>
                      )}
                      {ev.note && <p className="text-[11px] text-slate-500 leading-relaxed break-words">{ev.note}</p>}
                      {onCreateManaged && (
                        <button
                          onClick={() => onCreateManaged(ev)}
                          className="w-full py-2 bg-emerald-600 active:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
                        >
                          管理イベントを作成
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
