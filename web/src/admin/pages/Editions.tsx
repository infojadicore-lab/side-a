import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, authHeaders } from '../../lib/api.js';
import type { Edition, EditionsPage, EditionSong, EditionSongsPayload } from '../../lib/types.js';
import { photoSrc } from '../../lib/content.js';
import { Spinner, useBusyKey } from '../../components/Spinner.js';

const LIMIT = 5;

interface EditionForm {
  kind: string;
  name: string;
  status: string;
  album: string;
  artist: string;
  date: string;
  venue: string;
  price: string;
  capacity: string;
  adminCap: string;
  publicCap: string;
  tixUrl: string;
  tixId: string;
  address: string;
  landmark: string;
  directionsUrl: string;
  mapUrl: string;
  photos: string;
  flyer: string;
  meta: string;
}

interface AdminPick {
  id: string | null;
  title: string;
  artist: string;
  note: string;
  link: string;
  cover: string;
}

const EMPTY_FORM: EditionForm = {
  kind: 'physical',
  name: '',
  status: 'upcoming',
  album: '',
  artist: '',
  date: '',
  venue: '',
  price: '',
  capacity: '',
  adminCap: '5',
  publicCap: '5',
  tixUrl: '',
  tixId: '',
  address: '',
  landmark: '',
  directionsUrl: '',
  mapUrl: '',
  photos: '',
  flyer: '',
  meta: '',
};

function metaString(meta: Record<string, unknown> | null, key: string): string {
  const value = meta?.[key];
  return typeof value === 'string' ? value : '';
}

function metaList(meta: Record<string, unknown> | null, key: string): string {
  const value = meta?.[key];
  if (!Array.isArray(value)) return '';
  return value.filter((row): row is string => typeof row === 'string').join('\n');
}

function toLocalInput(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  } catch {
    return '';
  }
}

export function EditionsManager(): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1);
  const [editions, setEditions] = useState<Edition[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [form, setForm] = useState<EditionForm>(EMPTY_FORM);
  const [editId, setEditId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [listError, setListError] = useState('');
  const [syncVals, setSyncVals] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [busyKey, runBusy] = useBusyKey();
  const [adminPicks, setAdminPicks] = useState<AdminPick[]>([]);
  const [publicPicks, setPublicPicks] = useState<EditionSong[]>([]);
  const [removedPickIds, setRemovedPickIds] = useState<string[]>([]);
  const [picksMsg, setPicksMsg] = useState('');
  const [picksBusy, setPicksBusy] = useState(false);
  const [flyerBusy, setFlyerBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState<string | null>(null);
  const flyerInput = useRef<HTMLInputElement>(null);
  const pickInputs = useRef<Record<number, HTMLInputElement | null>>({});

  const load = useCallback((p: number) => {
    // Admin list includes drafts. The public list hides them, so it cannot be
    // used here anymore.
    void api<EditionsPage>(`/api/admin/editions?page=${p}&limit=${LIMIT}`).then((res) => {
      if (!res.ok) {
        setEditions([]);
        setTotal(0);
        setTotalPages(1);
        setListError(res.status === 401 ? 'Sign in to load drafts and editions.' : 'Could not load editions.');
        return;
      }
      setListError('');
      setEditions(res.body?.editions ?? []);
      setTotal(res.body?.total ?? 0);
      setTotalPages(res.body?.totalPages ?? 1);
    });
  }, []);

  useEffect(() => {
    load(page);
  }, [page, load]);

  const gotoPage = (p: number | 'prev' | 'next'): void => {
    const nextPage = p === 'prev' ? Math.max(1, page - 1) : p === 'next' ? Math.min(totalPages, page + 1) : p;
    setParams(nextPage === 1 ? {} : { page: String(nextPage) });
  };

  const set = (k: keyof EditionForm, v: string): void => setForm((f) => ({ ...f, [k]: v }));

  const setPick = (index: number, key: keyof Omit<AdminPick, 'id'>, value: string): void => {
    setAdminPicks((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  };

  const addPickRow = (): void => {
    const cap = Number(form.adminCap.trim() || '0');
    if (!Number.isInteger(cap) || cap <= 0) {
      setPicksMsg('Set a Side A song cap above zero first.');
      return;
    }
    if (adminPicks.length >= cap) {
      setPicksMsg(`This edition has ${cap} Side A slot${cap === 1 ? '' : 's'}. Raise the cap to add more.`);
      return;
    }
    setPicksMsg('');
    setAdminPicks((rows) => [...rows, { id: null, title: '', artist: '', note: '', link: '', cover: '' }]);
  };

  const removePickRow = (index: number): void => {
    const row = adminPicks[index];
    if (row?.id) setRemovedPickIds((ids) => [...ids, row.id as string]);
    setAdminPicks((rows) => rows.filter((_, i) => i !== index));
    setPicksMsg('');
  };

  const resetPicks = (): void => {
    setAdminPicks([]);
    setPublicPicks([]);
    setRemovedPickIds([]);
    setPicksMsg('');
  };

  const loadPicks = (editionId: string): void => {
    setPicksMsg('Loading picks…');
    void api<EditionSongsPayload>(`/api/admin/editions/${editionId}/songs`).then((res) => {
      if (!res.ok) {
        setPicksMsg('Could not load the picks for this edition.');
        return;
      }
      setAdminPicks(
        res.body.admin.map((song) => ({
          id: song.id,
          title: song.title,
          artist: song.artist,
          note: song.note ?? '',
          link: song.link ?? '',
          cover: song.cover_url ?? '',
        })),
      );
      setPublicPicks(res.body.public);
      setRemovedPickIds([]);
      setPicksMsg('');
    });
  };

  const savePicks = async (editionId: string): Promise<string | null> => {
    const valid = adminPicks.filter((pick) => pick.title.trim() || pick.artist.trim());
    const incomplete = valid.find((pick) => !pick.title.trim() || !pick.artist.trim());
    if (incomplete) return 'Each Side A pick needs a song or album and an artist.';
    for (const id of removedPickIds) {
      const res = await api(`/api/admin/edition-songs/${id}`, { method: 'DELETE' });
      if (!res.ok) return (res.body as { error?: string }).error ?? 'Could not remove one of the picks.';
    }
    for (const pick of valid) {
      const body = JSON.stringify({
        title: pick.title.trim(),
        artist: pick.artist.trim(),
        note: pick.note.trim() || null,
        link: pick.link.trim() || null,
        cover_url: pick.cover.trim() || null,
      });
      const res = pick.id
        ? await api(`/api/admin/edition-songs/${pick.id}`, { method: 'PATCH', body })
        : await api(`/api/admin/editions/${editionId}/songs`, { method: 'POST', body });
      if (!res.ok) {
        const data = res.body as { error?: string; issues?: { message?: string }[] };
        return data.issues?.[0]?.message ?? data.error ?? 'Could not save one of the picks.';
      }
    }
    return null;
  };

  const savePublicPick = (song: EditionSong, status: 'published' | 'hidden'): void => {
    if (picksBusy) return;
    setPicksBusy(true);
    setPicksMsg('');
    void api<{ song: EditionSong; error?: string }>(`/api/admin/edition-songs/${song.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
      .then((res) => {
        if (!res.ok) {
          setPicksMsg(res.body.error ?? 'Could not update that pick.');
          return;
        }
        setPublicPicks((rows) => rows.map((row) => (row.id === res.body.song.id ? res.body.song : row)));
        setPicksMsg(status === 'hidden' ? 'Pick hidden from the room board.' : 'Pick is back on the room board.');
      })
      .catch(() => setPicksMsg('Could not update that pick.'))
      .finally(() => setPicksBusy(false));
  };

  const removePublicPick = (song: EditionSong): void => {
    if (picksBusy) return;
    setPicksBusy(true);
    setPicksMsg('');
    void api(`/api/admin/edition-songs/${song.id}`, { method: 'DELETE' })
      .then((res) => {
        if (!res.ok) {
          setPicksMsg((res.body as { error?: string }).error ?? 'Could not remove that pick.');
          return;
        }
        setPublicPicks((rows) => rows.filter((row) => row.id !== song.id));
        setPicksMsg('Pick removed from the room board.');
      })
      .catch(() => setPicksMsg('Could not remove that pick.'))
      .finally(() => setPicksBusy(false));
  };

  const uploadFlyer = (file: File | undefined): void => {
    if (!file || flyerBusy || !editId) return;
    setFlyerBusy(true);
    setMsg('');
    const body = new FormData();
    body.append('file', file);
    void api<{ flyer?: string; message?: string }>(`/api/admin/editions/${editId}/flyer`, { method: 'POST', body })
      .then((res) => {
        if (!res.ok) {
          setMsg(res.body.message ?? 'Could not upload the flyer.');
          return;
        }
        setForm((f) => ({ ...f, flyer: res.body.flyer ?? '' }));
        setMsg('Flyer saved. It replaces the video placeholder on the Editions page.');
      })
      .catch(() => setMsg('Could not upload the flyer.'))
      .finally(() => setFlyerBusy(false));
  };

  const removeFlyer = (): void => {
    if (flyerBusy) return;
    if (!editId) {
      setForm((f) => ({ ...f, flyer: '' }));
      return;
    }
    setFlyerBusy(true);
    void api(`/api/admin/editions/${editId}/flyer`, { method: 'DELETE' })
      .then((res) => {
        if (!res.ok) {
          setMsg('Could not remove the flyer.');
          return;
        }
        setForm((f) => ({ ...f, flyer: '' }));
        setMsg('Flyer removed. The video placeholder is back.');
      })
      .catch(() => setMsg('Could not remove the flyer.'))
      .finally(() => setFlyerBusy(false));
  };

  const uploadPickCover = (index: number, file: File | undefined): void => {
    if (!file || coverBusy) return;
    setCoverBusy(`pick-${index}`);
    setPicksMsg('');
    const body = new FormData();
    body.append('file', file);
    void api<{ key?: string; message?: string }>('/api/admin/edition-picks/cover', { method: 'POST', body })
      .then((res) => {
        if (!res.ok) {
          setPicksMsg(res.body.message ?? 'Could not upload that cover.');
          return;
        }
        setAdminPicks((rows) =>
          rows.map((row, i) => (i === index ? { ...row, cover: res.body.key ?? '' } : row)),
        );
      })
      .catch(() => setPicksMsg('Could not upload that cover.'))
      .finally(() => setCoverBusy(null));
  };

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (saving) return;
    let meta: Record<string, unknown> | null = null;
    if (form.meta.trim()) {
      try {
        meta = JSON.parse(form.meta.trim()) as Record<string, unknown>;
      } catch {
        setMsg('Meta must be valid JSON');
        return;
      }
    }
    meta = meta ?? {};
    const setOrDelete = (key: string, value: string): void => {
      const trimmed = value.trim();
      if (trimmed) meta![key] = trimmed;
      else delete meta![key];
    };
    setOrDelete('flyer', form.flyer);
    setOrDelete('address', form.address);
    setOrDelete('landmark', form.landmark);
    setOrDelete('directionsUrl', form.directionsUrl);
    setOrDelete('mapUrl', form.mapUrl);
    const photos = form.photos
      .split('\n')
      .map((row) => row.trim())
      .filter(Boolean);
    if (photos.length > 0) meta.photos = photos;
    else delete meta.photos;
    if (Object.keys(meta).length === 0) meta = null;
    const wholeNumber = (value: string): number | null | 'invalid' => {
      const trimmed = value.trim();
      if (!trimmed) return null;
      const parsed = Number(trimmed);
      return Number.isInteger(parsed) ? parsed : 'invalid';
    };
    const price = wholeNumber(form.price);
    const capacity = wholeNumber(form.capacity);
    if (price === 'invalid' || capacity === 'invalid') {
      setMsg('Price and capacity must be whole numbers');
      return;
    }
    if ((price !== null && price < 0) || (capacity !== null && capacity < 1)) {
      setMsg('Price cannot be negative and capacity must be above zero');
      return;
    }
    const adminCap = form.adminCap.trim() === '' ? 0 : Number(form.adminCap);
    const publicCap = form.publicCap.trim() === '' ? 0 : Number(form.publicCap);
    if (!Number.isInteger(adminCap) || !Number.isInteger(publicCap) || adminCap < 0 || publicCap < 0) {
      setMsg('Song slots must be whole numbers of zero or more');
      return;
    }
    if (adminCap > 10 || publicCap > 10 || adminCap + publicCap > 10) {
      setMsg('Song slots cannot add up to more than 10. Split them between Side A and the room.');
      return;
    }
    const validPicks = adminPicks.filter((pick) => pick.title.trim() || pick.artist.trim());
    if (validPicks.some((pick) => !pick.title.trim() || !pick.artist.trim())) {
      setMsg('Each Side A pick needs a song or album and an artist.');
      return;
    }
    if (validPicks.length > adminCap) {
      setMsg(`You added ${validPicks.length} Side A picks but the cap is ${adminCap}. Raise the cap or remove one.`);
      return;
    }
    const payload = {
      name: form.name.trim() || null,
      kind: form.kind,
      album: form.album.trim() || null,
      artist: form.artist.trim() || null,
      date: form.date ? new Date(form.date).toISOString() : null,
      venue: form.venue.trim() || null,
      price,
      capacity,
      status: form.status,
      tix_africa_url: form.tixUrl.trim() || null,
      tix_africa_event_id: form.tixId.trim() || null,
      admin_song_cap: adminCap,
      public_song_cap: publicCap,
      meta,
    };
    const url = editId ? `/api/admin/editions/${editId}` : '/api/admin/editions';
    const method = editId ? 'PATCH' : 'POST';
    setSaving(true);
    void api<{ edition?: Edition }>(url, { method, body: JSON.stringify(payload) })
      .then(async (res) => {
        if (!res.ok) {
          const b = res.body as { issues?: { message?: string }[]; error?: string };
          setMsg(b.issues?.[0]?.message ?? b.error ?? JSON.stringify(res.body));
          return;
        }
        const editionId = editId ?? res.body.edition?.id;
        let pickError: string | null = null;
        if (editionId) pickError = await savePicks(editionId);
        if (editId) {
          setMsg(pickError ? `Edition updated. One pick did not save: ${pickError}` : 'Edition updated.');
          setEditId(null);
          setForm(EMPTY_FORM);
          resetPicks();
          load(page);
        } else {
          const newIdx = res.body.edition?.idx;
          const pickCount = validPicks.length;
          setMsg(
            pickError
              ? `Edition created. One pick did not save: ${pickError}`
              : `Edition created with ${pickCount} Side A pick${pickCount === 1 ? '' : 's'}. idx auto-assigned.`,
          );
          setForm(EMPTY_FORM);
          resetPicks();
          if (newIdx) {
            const target = Math.min(Math.ceil(newIdx / LIMIT), Math.ceil((total + 1) / LIMIT) || 1);
            if (target !== page) {
              setParams(target === 1 ? {} : { page: String(target) });
              return;
            }
          }
          load(page);
        }
      })
      .finally(() => {
        setSaving(false);
      });
  };

  const startEdit = (ed: Edition): void => {
    setForm({
      kind: ed.kind || 'physical',
      name: ed.name || '',
      status: ed.status,
      album: ed.album || '',
      artist: ed.artist || '',
      date: ed.date ? toLocalInput(ed.date) : '',
      venue: ed.venue || '',
      price: ed.price === null ? '' : String(ed.price),
      capacity: ed.capacity === null ? '' : String(ed.capacity),
      adminCap: String(ed.admin_song_cap ?? 5),
      publicCap: String(ed.public_song_cap ?? 5),
      tixUrl: ed.tix_africa_url || '',
      tixId: ed.tix_africa_event_id || '',
      address: metaString(ed.meta, 'address'),
      landmark: metaString(ed.meta, 'landmark'),
      directionsUrl: metaString(ed.meta, 'directionsUrl'),
      mapUrl: metaString(ed.meta, 'mapUrl'),
      photos: metaList(ed.meta, 'photos'),
      flyer: metaString(ed.meta, 'flyer'),
      meta: ed.meta
        ? JSON.stringify(
            Object.fromEntries(
              Object.entries(ed.meta).filter(
                ([key]) => !['address', 'landmark', 'directionsUrl', 'mapUrl', 'photos', 'flyer'].includes(key),
              ),
            ),
          )
        : '',
    });
    setEditId(ed.id);
    setRemovedPickIds([]);
    setPicksMsg('');
    loadPicks(ed.id);
    setMsg('Editing this edition. idx is automatic and stays fixed.');
  };

  // Photos are managed separately from the form save: upload and remove hit the
  // API straight away, then the form keeps the returned list so a later PATCH
  // writes the same values instead of wiping them.
  const applyPhotos = (photos: string[]): void => {
    setForm((f) => ({ ...f, photos: photos.join('\n') }));
    setEditions((rows) =>
      rows.map((row) => (row.id === editId ? { ...row, meta: { ...(row.meta ?? {}), photos } } : row)),
    );
  };

  const photoUpload = (files: FileList | null): void => {
    if (!editId || !files || files.length === 0 || uploading) return;
    const body = new FormData();
    Array.from(files).forEach((file) => body.append('photos', file));
    setUploading(true);
    setMsg('');
    void fetch(`/api/admin/editions/${editId}/photos`, { method: 'POST', headers: authHeaders(), body })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          photos?: string[];
          added?: string[];
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          setMsg(data.message ?? data.error ?? 'Upload failed');
          return;
        }
        applyPhotos(data.photos ?? []);
        const count = data.added?.length ?? 0;
        setMsg(`${count} photo${count === 1 ? '' : 's'} uploaded`);
      })
      .catch(() => setMsg('Upload failed'))
      .finally(() => setUploading(false));
  };

  const removePhoto = (photo: string): void => {
    if (!editId || uploading) return;
    setUploading(true);
    setMsg('');
    void fetch(`/api/admin/editions/${editId}/photos`, {
      method: 'DELETE',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          photos?: string[];
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          setMsg(data.message ?? data.error ?? 'Could not remove photo');
          return;
        }
        applyPhotos(data.photos ?? []);
        setMsg('Photo removed');
      })
      .catch(() => setMsg('Could not remove photo'))
      .finally(() => setUploading(false));
  };

  const addPhotoUrl = (): void => {
    if (!editId || uploading) return;
    const url = photoUrl.trim();
    if (!url) return;
    setUploading(true);
    setMsg('');
    void fetch(`/api/admin/editions/${editId}/photos/link`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          photos?: string[];
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          setMsg(data.message ?? data.error ?? 'Could not add that URL');
          return;
        }
        applyPhotos(data.photos ?? []);
        setPhotoUrl('');
        setMsg('Photo added');
      })
      .catch(() => setMsg('Could not add that URL'))
      .finally(() => setUploading(false));
  };

  const photoList = form.photos
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean);

  const editionTime = (e: Edition): number => (e.date ? new Date(e.date).getTime() : Number.NaN);
  const byDate = (direction: 1 | -1) => (a: Edition, b: Edition): number => {
    const at = editionTime(a);
    const bt = editionTime(b);
    if (Number.isNaN(at) && Number.isNaN(bt)) return a.idx - b.idx;
    if (Number.isNaN(at)) return 1; // undated rows sit at the end
    if (Number.isNaN(bt)) return -1;
    return (at - bt) * direction;
  };
  const draftList = editions.filter((e) => e.status === 'draft').sort((a, b) => a.idx - b.idx);
  const upcomingList = editions.filter((e) => e.status === 'upcoming').sort(byDate(1));
  const pastList = editions.filter((e) => e.status === 'past').sort(byDate(-1));
  const sections = [
    { label: 'Drafts — hidden from the public site', rows: draftList },
    { label: 'Upcoming — nearest first', rows: upcomingList },
    { label: 'Past — latest first', rows: pastList },
  ].filter((section) => section.rows.length > 0);
  const ordered = [...draftList, ...upcomingList, ...pastList];

  return (
    <section className="screen active">
      <h2 className="section-title">Editions</h2>
      <p className="lede">
        Create an edition with the details you have. Every field is optional and idx is assigned automatically. An
        upcoming edition without a date is saved as a draft and stays off the public site until you add a date and set
        it to Upcoming.
      </p>
      <div className="card" style={{ marginTop: 20 }}>
        <p className="panel-label">New edition — all fields optional</p>
        <form className="rec-form" style={{ maxWidth: '100%' }} onSubmit={submit}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="ed-kind">Kind</label>
              <select id="ed-kind" value={form.kind} onChange={(e) => set('kind', e.target.value)} style={selectStyle}>
                <option value="physical">Physical</option>
                <option value="virtual">Virtual</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ed-name">Name</label>
              <input
                id="ed-name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Edition 05 — Virtual Listening Room"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-status">Status</label>
              <select
                id="ed-status"
                value={form.status}
                onChange={(e) => set('status', e.target.value)}
                style={selectStyle}
              >
                <option value="draft">Draft</option>
                <option value="upcoming">Upcoming</option>
                <option value="past">Past</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ed-album">Album</label>
              <input
                id="ed-album"
                value={form.album}
                onChange={(e) => set('album', e.target.value)}
                placeholder="Discovery"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-artist">Artist</label>
              <input
                id="ed-artist"
                value={form.artist}
                onChange={(e) => set('artist', e.target.value)}
                placeholder="Daft Punk"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-date">Date</label>
              <input
                id="ed-date"
                type="datetime-local"
                value={form.date}
                onChange={(e) => set('date', e.target.value)}
              />
              <p className="hint">No date saves the edition as a draft. Add a date and set Upcoming to publish.</p>
            </div>
            <div className="field">
              <label htmlFor="ed-venue">Venue</label>
              <input
                id="ed-venue"
                value={form.venue}
                onChange={(e) => set('venue', e.target.value)}
                placeholder="PANU, Victoria Island / Virtual — Spaces"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-price">Price (₦)</label>
              <input
                id="ed-price"
                type="number"
                value={form.price}
                onChange={(e) => set('price', e.target.value)}
                placeholder="15000"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-capacity">Capacity</label>
              <input
                id="ed-capacity"
                type="number"
                value={form.capacity}
                onChange={(e) => set('capacity', e.target.value)}
                placeholder="30"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-admin-cap">Side A song slots</label>
              <input
                id="ed-admin-cap"
                type="number"
                min={0}
                max={10}
                value={form.adminCap}
                onChange={(e) => set('adminCap', e.target.value)}
              />
              <p className="hint">Side A picks on this edition.</p>
            </div>
            <div className="field">
              <label htmlFor="ed-public-cap">Room song slots</label>
              <input
                id="ed-public-cap"
                type="number"
                min={0}
                max={10}
                value={form.publicCap}
                onChange={(e) => set('publicCap', e.target.value)}
              />
              <p className="hint">Attendee picks. Both caps add up to 10 or less.</p>
            </div>
            <div className="field">
              <label htmlFor="ed-tix-url">Tix Africa URL</label>
              <input
                id="ed-tix-url"
                value={form.tixUrl}
                onChange={(e) => set('tixUrl', e.target.value)}
                placeholder="https://tix.africa/event/side-a-05"
              />
              <p className="hint">One event per edition</p>
            </div>
            <div className="field">
              <label htmlFor="ed-tix-id">Tix Africa Event ID</label>
              <input
                id="ed-tix-id"
                value={form.tixId}
                onChange={(e) => set('tixId', e.target.value)}
                placeholder="side-a-05"
              />
            </div>
          </div>
          <p className="panel-label" style={{ marginTop: 16 }}>
            Venue details and photos (optional, shown on the editions page)
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="ed-address">Street address</label>
              <input
                id="ed-address"
                value={form.address}
                onChange={(e) => set('address', e.target.value)}
                placeholder="9 Otunba Adedoyin Ogungbe Crescent, Lekki Phase 1, Lagos"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-landmark">Landmark</label>
              <input
                id="ed-landmark"
                value={form.landmark}
                onChange={(e) => set('landmark', e.target.value)}
                placeholder="Off Admiralty Way"
              />
            </div>
            <div className="field">
              <label htmlFor="ed-directions">Directions URL</label>
              <input
                id="ed-directions"
                value={form.directionsUrl}
                onChange={(e) => set('directionsUrl', e.target.value)}
                placeholder="https://maps.google.com/?q=..."
              />
            </div>
            <div className="field">
              <label htmlFor="ed-map">Map link (optional)</label>
              <input
                id="ed-map"
                value={form.mapUrl}
                onChange={(e) => set('mapUrl', e.target.value)}
                placeholder="https://www.google.com/maps/..."
              />
              <p className="hint">
                Leave blank and the Editions page builds a Google map from the address, or the venue when there is no
                address. A map image link also works.
              </p>
            </div>
          </div>
          <div className="field">
            <label>Room photos</label>
            {editId ? (
              <>
                {photoList.length > 0 ? (
                  <div className="photo-grid">
                    {photoList.map((photo) => (
                      <div className="photo-thumb" key={photo}>
                        <img src={photoSrc(photo)} alt="" loading="lazy" />
                        <button
                          type="button"
                          className="photo-remove"
                          aria-label="Remove photo"
                          title="Remove photo"
                          disabled={uploading}
                          onClick={() => removePhoto(photo)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="hint">No photos yet.</p>
                )}
                <div className="photo-actions">
                  <label className="btn small">
                    {uploading ? <Spinner /> : null} {uploading ? 'Working…' : 'Upload photos'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                      multiple
                      hidden
                      disabled={uploading}
                      onChange={(e) => {
                        photoUpload(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <input
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder="Or paste an image URL"
                  />
                  <button
                    type="button"
                    className="btn small"
                    onClick={addPhotoUrl}
                    disabled={uploading || !photoUrl.trim()}
                  >
                    Add URL
                  </button>
                </div>
                <p className="hint">Uploads save straight away. The newest past edition feeds the room photos on Home and Editions.</p>
              </>
            ) : (
              <p className="hint">Save the edition first, then add photos here.</p>
            )}
          </div>
          <div className="field">
            <label htmlFor="ed-meta">Other meta JSON (virtual streamUrl, etc.)</label>
            <textarea
              id="ed-meta"
              value={form.meta}
              onChange={(e) => set('meta', e.target.value)}
              placeholder='{"streamUrl":"https://..."}'
            />
          </div>

          <div className="admin-flyer">
            <div>
              <p className="panel-label" style={{ margin: 0 }}>Edition flyer</p>
              <p className="hint">
                Optional. When a flyer is set, it replaces the recap video on the Editions page. Without one the
                video loop plays.
              </p>
            </div>
            <div className="admin-cover-row">
              <input
                value={form.flyer}
                onChange={(e) => set('flyer', e.target.value)}
                placeholder="Paste a flyer image link"
                aria-label="Edition flyer link"
              />
              <button
                type="button"
                className="admin-cover-btn"
                onClick={() => flyerInput.current?.click()}
                disabled={!editId || flyerBusy}
              >
                {flyerBusy ? 'Uploading…' : 'Upload'}
              </button>
              <input
                ref={flyerInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                hidden
                onChange={(e) => {
                  uploadFlyer(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
            {form.flyer ? (
              <div className="admin-cover-preview">
                <img src={photoSrc(form.flyer)} alt="Edition flyer preview" />
                <button type="button" onClick={removeFlyer} disabled={flyerBusy}>
                  Remove flyer
                </button>
              </div>
            ) : null}
            {!editId ? (
              <p className="admin-flyer-note">Save the edition first to upload a file, or paste a link now.</p>
            ) : null}
          </div>

          <div className="admin-picks">
            <div className="admin-picks-head">
              <div>
                <p className="panel-label" style={{ margin: 0 }}>
                  Side A picks for this edition
                </p>
                <p className="hint">
                  Add the records Side A wants in the room. These appear on the Side A board, not the room board.
                </p>
              </div>
              <span className="admin-picks-count">
                {adminPicks.length} / {form.adminCap.trim() || '0'}
              </span>
            </div>
            {adminPicks.length === 0 ? (
              <p className="hint">No Side A pick yet. Add one below.</p>
            ) : (
              adminPicks.map((pick, index) => (
                <div className="admin-pick-row" key={pick.id ?? `new-${index}`}>
                  <div className="admin-pick-top">
                    <span className="admin-pick-tag">{pick.id ? 'Saved pick' : 'New pick'}</span>
                    <button type="button" className="btn small" onClick={() => removePickRow(index)}>
                      Remove
                    </button>
                  </div>
                  <div className="admin-pick-grid">
                    <div className="field">
                      <label htmlFor={`pick-title-${index}`}>Song or album</label>
                      <input
                        id={`pick-title-${index}`}
                        value={pick.title}
                        maxLength={200}
                        onChange={(e) => setPick(index, 'title', e.target.value)}
                        placeholder="Optimistic"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`pick-artist-${index}`}>Artist</label>
                      <input
                        id={`pick-artist-${index}`}
                        value={pick.artist}
                        maxLength={200}
                        onChange={(e) => setPick(index, 'artist', e.target.value)}
                        placeholder="Sounds of Blackness"
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`pick-note-${index}`}>Why this one? (optional)</label>
                    <input
                      id={`pick-note-${index}`}
                      value={pick.note}
                      maxLength={500}
                      onChange={(e) => setPick(index, 'note', e.target.value)}
                      placeholder="One line for the room."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`pick-link-${index}`}>Listening link (optional)</label>
                    <input
                      id={`pick-link-${index}`}
                      value={pick.link}
                      onChange={(e) => setPick(index, 'link', e.target.value)}
                      placeholder="https://open.spotify.com/..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`pick-cover-${index}`}>Album cover (optional)</label>
                    <div className="admin-cover-row">
                      <input
                        id={`pick-cover-${index}`}
                        value={pick.cover}
                        onChange={(e) => setPick(index, 'cover', e.target.value)}
                        placeholder="Paste an image link"
                      />
                      <button
                        type="button"
                        className="admin-cover-btn"
                        onClick={() => pickInputs.current[index]?.click()}
                        disabled={coverBusy === `pick-${index}`}
                      >
                        {coverBusy === `pick-${index}` ? 'Uploading…' : 'Upload'}
                      </button>
                      <input
                        ref={(el) => {
                          pickInputs.current[index] = el;
                        }}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                        hidden
                        onChange={(e) => {
                          uploadPickCover(index, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </div>
                    {pick.cover ? (
                      <div className="admin-cover-preview">
                        <img src={photoSrc(pick.cover)} alt="" />
                        <button type="button" onClick={() => setPick(index, 'cover', '')}>
                          Remove cover
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            <button
              type="button"
              className="btn small"
              onClick={addPickRow}
              disabled={adminPicks.length >= (Number(form.adminCap.trim() || '0') || 0)}
            >
              Add another Side A pick
            </button>
            <p className="hint">Picks save with the edition. Existing picks can be edited or removed here.</p>
          </div>

          {editId ? (
            <div className="admin-picks">
              <div className="admin-picks-head">
                <div>
                  <p className="panel-label" style={{ margin: 0 }}>
                    Room picks from attendees
                  </p>
                  <p className="hint">Signed-in attendees add these. You can hide or remove a pick.</p>
                </div>
                <span className="admin-picks-count">
                  {publicPicks.length} / {form.publicCap.trim() || '0'}
                </span>
              </div>
              {publicPicks.length === 0 ? (
                <p className="hint">No attendee picks yet.</p>
              ) : (
                publicPicks.map((song) => (
                  <div className="admin-room-pick" key={song.id}>
                    <div className="admin-room-pick-main">
                      <p className="board-title" style={{ margin: 0 }}>
                        {song.title} <span style={{ color: 'var(--muted)' }}>by {song.artist}</span>
                        {song.status === 'hidden' ? <span className="pill">hidden</span> : null}
                      </p>
                      <p className="board-meta" style={{ marginTop: 3 }}>
                        by {song.author_name} · {song.upvotes} up · {song.downvotes} down
                        {song.note ? ` · ${song.note}` : ''}
                      </p>
                    </div>
                    <div className="admin-room-pick-actions">
                      <button
                        type="button"
                        className="btn small"
                        disabled={picksBusy}
                        onClick={() => savePublicPick(song, song.status === 'hidden' ? 'published' : 'hidden')}
                      >
                        {song.status === 'hidden' ? 'Show' : 'Hide'}
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        disabled={picksBusy}
                        onClick={() => removePublicPick(song)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}
          {picksMsg ? <p className="hint" role="status">{picksMsg}</p> : null}

          <button type="submit" className="btn primary" disabled={saving} aria-busy={saving}>
            {saving ? <Spinner /> : null} {editId ? 'Update edition' : 'Create edition'}
          </button>
          {editId ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditId(null);
                setForm(EMPTY_FORM);
                resetPicks();
                setMsg('');
              }}
            >
              Cancel edit
            </button>
          ) : null}
          <p className="err show" style={{ display: msg ? 'block' : 'none' }}>
            {msg}
          </p>
        </form>
      </div>
      <div className="table-head">
        <p className="panel-label" style={{ margin: 0 }}>
          All editions
        </p>
        <button type="button" className="btn small" onClick={() => load(page)}>
          Reload
        </button>
      </div>
      <div className="card" style={{ marginTop: 12, padding: '0 14px' }}>
        {ordered.length === 0 ? (
          <p className="board-empty">{listError || 'No editions — created editions will appear here.'}</p>
        ) : (
          <>
            {sections.map((section) => (
              <div key={section.label}>
                <p className="panel-label" style={{ marginTop: 12 }}>
                  {section.label}
                </p>
                {section.rows.map((e) => {
                  const title = e.name || e.album || `Edition ${String(e.idx).padStart(2, '0')}`;
                  const details = [
                    [e.album, e.artist].filter(Boolean).join(' — '),
                    e.venue,
                    e.price !== null ? `₦${e.price}` : null,
                    e.capacity !== null
                      ? `${e.spots_sold}/${e.capacity} sold (left ${e.spotsLeft ?? 0})`
                      : `${e.spots_sold} sold`,
                    e.date ? new Date(e.date).toLocaleDateString() : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <div key={e.id} className="board-row" style={{ alignItems: 'center' }}>
                      <div className="board-rank">{e.idx}</div>
                      <div className="board-main">
                        <p className="board-title">
                          {title} <span className="kind-badge">{e.kind || 'physical'}</span>{' '}
                          <span className="pill">{e.status}</span>
                        </p>
                        <p className="board-meta">{details}</p>
                        {e.tix_africa_url ? (
                          <p style={{ fontSize: 12.5, marginTop: 6 }}>
                            <a href={e.tix_africa_url} target="_blank" rel="noopener noreferrer">
                              {e.tix_africa_url}
                            </a>{' '}
                            {e.tix_africa_event_id || ''}
                          </p>
                        ) : null}
                        {e.meta ? (
                          <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                            meta: {JSON.stringify(e.meta).slice(0, 120)}
                          </p>
                        ) : null}
                        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                          <input
                            type="number"
                            placeholder="spotsSold"
                            value={syncVals[e.id] ?? ''}
                            onChange={(ev) => setSyncVals((s) => ({ ...s, [e.id]: ev.target.value }))}
                            style={syncInputStyle}
                          />
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => {
                              const v = parseInt(syncVals[e.id] ?? '', 10);
                              if (isNaN(v)) return;
                              runBusy(
                                `sync-${e.id}`,
                                api(`/api/admin/sync/editions/${e.id}`, {
                                  method: 'POST',
                                  body: JSON.stringify({ spotsSold: v }),
                                }).then(() => load(page)),
                              );
                            }}
                            disabled={busyKey === `sync-${e.id}`}
                            aria-busy={busyKey === `sync-${e.id}`}
                          >
                            {busyKey === `sync-${e.id}` ? <Spinner /> : null} Sync spots
                          </button>
                          <button type="button" className="btn small" onClick={() => startEdit(e)}>
                            Edit
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}
        <div className="update-filter" style={{ justifyContent: 'center', margin: '16px 0 12px' }}>
          {total > LIMIT ? (
            <>
              <button type="button" className="btn small" disabled={page <= 1} onClick={() => gotoPage('prev')}>
                Prev
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={p === page ? 'active' : ''}
                  style={pagerBtnStyle(p === page)}
                  onClick={() => gotoPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                className="btn small"
                disabled={page >= totalPages}
                onClick={() => gotoPage('next')}
              >
                Next
              </button>
            </>
          ) : null}
        </div>
        <p className="panel-label" style={{ textAlign: 'center', margin: '0 0 12px' }}>
          {total} edition{total === 1 ? '' : 's'} · page {page} of {totalPages}
        </p>
      </div>
    </section>
  );
}

const selectStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--plum-900)',
  border: '1px solid var(--line-strong)',
  borderRadius: 6,
  padding: '11px 13px',
  color: 'var(--cream)',
};

const syncInputStyle: React.CSSProperties = {
  width: 120,
  background: 'var(--plum-900)',
  border: '1px solid var(--line-strong)',
  borderRadius: 6,
  padding: '7px 9px',
  color: 'var(--cream)',
};

function pagerBtnStyle(active: boolean): React.CSSProperties {
  return {
    fontSize: 12.5,
    border: '1px solid var(--line-strong)',
    borderRadius: 20,
    padding: '5px 12px',
    background: active ? 'var(--gold)' : 'transparent',
    color: active ? 'var(--plum-950)' : 'var(--muted)',
    cursor: 'pointer',
  };
}
