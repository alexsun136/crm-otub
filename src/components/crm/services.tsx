import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { catalogSchema, changeCatalog, type CatalogInput } from '@/lib/crm.functions';
import { catalogStatusNames, characteristicSchema, friendlyError, issuedDocumentOptions, money } from '@/lib/crm-rules';
import type { Characteristic, CrmData, Service, ServiceDirection } from '@/lib/crm-types';
import { useCrm } from './store';

const pageSize = 15;
const kindNames = { training: 'Обучение', other: 'Другая услуга' } as const;
const fullDate = (value: string) => new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const statusName = (status: string) => (status === 'archived' ? catalogStatusNames.archived : catalogStatusNames.active);
const parseCharacteristics = (value: unknown): Characteristic[] => { const parsed = characteristicSchema.array().safeParse(value); return parsed.success ? parsed.data : []; };

type DirectionForm = { direction?: ServiceDirection };
type ServiceForm = { service?: Service; directionId: string };

function useCatalogChange(onDone: () => void) {
  const call = useServerFn(changeCatalog); const { refresh } = useCrm(); const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (input: CatalogInput) => call({ data: input }),
    onSuccess: (_result, input) => { refresh(); setError(''); toast.success(input.action.endsWith('delete') ? 'Запись удалена' : 'Изменения сохранены'); onDone(); },
    onError: reason => { const message = friendlyError(reason); setError(message); toast.error(message); },
  });
  const run = (input: CatalogInput) => { const parsed = catalogSchema.safeParse(input); if (!parsed.success) { setError(parsed.error.issues.map(issue => issue.message).join('; ')); return; } setError(''); mutation.mutate(input); };
  return { run, error, pending: mutation.isPending };
}

export function ServiceSettings({ data }: { data: CrmData }) {
  const admin = data.roles.some(role => role.user_id === data.userId && role.role === 'admin');
  const [selected, setSelected] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(1);
  const [directionForm, setDirectionForm] = useState<DirectionForm | null>(null); const [serviceForm, setServiceForm] = useState<ServiceForm | null>(null);
  const directions = data.serviceDirections; const current = directions.find(direction => direction.id === selected);
  const remove = useCatalogChange(() => undefined);
  const query = search.trim().toLowerCase();
  const filtered = data.services.filter(service => (!current || service.direction_id === current.id) && service.name.toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)); const shownPage = Math.min(page, pages); const rows = filtered.slice((shownPage - 1) * pageSize, shownPage * pageSize);
  const directionName = (id: string) => directions.find(direction => direction.id === id)?.name ?? '—';
  const countOf = (id: string) => data.services.filter(service => service.direction_id === id).length;
  const pick = (id: string) => { setSelected(id); setPage(1); };
  const firstActive = directions.find(direction => direction.status === 'active');
  const newServiceDirection = current?.status === 'active' ? current.id : firstActive?.id ?? '';
  const removeDirection = (direction: ServiceDirection) => { if (window.confirm(`Удалить направление «${direction.name}»?`)) { remove.run({ action: 'direction_delete', id: direction.id }); if (countOf(direction.id) === 0) pick(''); } };
  const removeService = (service: Service) => { if (window.confirm(`Удалить услугу «${service.name}»? В ранее созданных документах она сохранится.`)) remove.run({ action: 'service_delete', id: service.id }); };
  return <div role="tabpanel" id="settings-services-panel" aria-labelledby="settings-services-tab">
    <p className="form-notice mb-5">{admin ? 'Услуги из справочника подставляются в предложения и договоры. Изменения не затрагивают уже созданные документы.' : 'Услуги подставляются в предложения и договоры. Редактирование справочника доступно только администратору.'}</p>
    <div className="services-layout">
      <aside className="services-directions" aria-label="Направления услуг">
        <h2>Направления</h2>
        <button type="button" className={`direction-item ${selected === '' ? 'selected' : ''}`} aria-pressed={selected === ''} onClick={() => pick('')}><span>Все направления</span><b>{data.services.length}</b></button>
        {directions.map(direction => <button type="button" key={direction.id} className={`direction-item ${selected === direction.id ? 'selected' : ''}`} aria-pressed={selected === direction.id} onClick={() => pick(direction.id)}><span>{direction.name}{direction.status === 'archived' && <em> · в архиве</em>}</span><b>{countOf(direction.id)}</b></button>)}
        {directions.length === 0 && <p className="text-xs text-muted-foreground">Направлений пока нет.</p>}
        {admin && <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={() => setDirectionForm({})}><Plus/>Добавить направление</Button>}
      </aside>
      <div className="min-w-0">
        {current && <section className="direction-card" aria-label={`Направление ${current.name}`}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <div className="min-w-0"><h2 className="truncate">{current.name}</h2><p>{current.description || 'Описание не заполнено.'}</p></div>
            {admin && <span className="flex shrink-0 gap-1"><Button type="button" size="icon" variant="ghost" title="Изменить направление" onClick={() => setDirectionForm({ direction: current })}><Pencil size={14}/></Button><Button type="button" size="icon" variant="ghost" title="Удалить направление" disabled={remove.pending} onClick={() => removeDirection(current)}><Trash2 size={14}/></Button></span>}
          </div>
          <dl><div><dt>ID</dt><dd>№ {current.number}</dd></div><div><dt>Статус</dt><dd>{statusName(current.status)}</dd></div><div><dt>Создано</dt><dd>{fullDate(current.created_at)}</dd></div><div><dt>Изменено</dt><dd>{fullDate(current.updated_at)}</dd></div></dl>
        </section>}
        {remove.error && <div className="form-error mb-4" role="alert">{remove.error}</div>}
        <div className="toolbar">
          <div className="search-box"><Search/><input className="field-input" aria-label="Поиск услуг по названию" placeholder="Поиск услуг по названию" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}/></div>
          {admin && <Button type="button" disabled={!newServiceDirection} title={newServiceDirection ? undefined : 'Сначала добавьте активное направление'} onClick={() => setServiceForm({ directionId: newServiceDirection })}><Plus/>Добавить услугу</Button>}
        </div>
        {rows.length === 0 ? <div className="empty-state"><strong>Услуг пока нет</strong><p>{query ? 'По вашему запросу ничего не найдено.' : admin ? 'Добавьте первую услугу в это направление.' : 'Администратор ещё не добавил услуги.'}</p></div> : <div className="table-wrap"><table className="crm-table services-table">
          <thead><tr><th>Название</th>{!current && <th>Направление</th>}<th>Цена</th><th>Ед. измерения</th><th>Часы</th>{admin && <th><span className="sr-only">Действия</span></th>}</tr></thead>
          <tbody>{rows.map(service => <tr key={service.id}>
            <td className="service-name"><button type="button" title={service.name} onClick={() => setServiceForm({ service, directionId: service.direction_id })}>{service.name}</button>{service.status === 'archived' && <span className="status-badge neutral mt-1">{statusName(service.status)}</span>}</td>
            {!current && <td>{directionName(service.direction_id)}</td>}<td>{money(service.price)}</td><td>{service.unit}</td><td>{service.hours ?? '—'}</td>
            {admin && <td><span className="flex gap-1"><Button type="button" size="icon" variant="ghost" title={`Изменить услугу ${service.name}`} onClick={() => setServiceForm({ service, directionId: service.direction_id })}><Pencil size={14}/></Button><Button type="button" size="icon" variant="ghost" title={`Удалить услугу ${service.name}`} disabled={remove.pending} onClick={() => removeService(service)}><Trash2 size={14}/></Button></span></td>}
          </tr>)}</tbody>
        </table></div>}
        <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground"><span>Всего: {filtered.length}</span>{pages > 1 && <span className="flex items-center gap-2"><Button type="button" size="icon" variant="ghost" title="Предыдущая страница" disabled={shownPage === 1} onClick={() => setPage(shownPage - 1)}><ChevronLeft size={15}/></Button>{shownPage} из {pages}<Button type="button" size="icon" variant="ghost" title="Следующая страница" disabled={shownPage === pages} onClick={() => setPage(shownPage + 1)}><ChevronRight size={15}/></Button></span>}</div>
      </div>
    </div>
    <Dialog open={!!directionForm} onOpenChange={open => { if (!open) setDirectionForm(null); }}><DialogContent className="form-dialog">{directionForm && <DirectionDialog key={directionForm.direction?.id ?? 'new'} form={directionForm} onClose={() => setDirectionForm(null)}/>}</DialogContent></Dialog>
    <Dialog open={!!serviceForm} onOpenChange={open => { if (!open) setServiceForm(null); }}><DialogContent className="form-dialog">{serviceForm && <ServiceDialog key={serviceForm.service?.id ?? 'new'} form={serviceForm} directions={directions} canEdit={admin} onClose={() => setServiceForm(null)}/>}</DialogContent></Dialog>
  </div>;
}

function DirectionDialog({ form, onClose }: { form: DirectionForm; onClose: () => void }) {
  const existing = form.direction; const change = useCatalogChange(onClose);
  const [name, setName] = useState(existing?.name ?? ''); const [description, setDescription] = useState(existing?.description ?? ''); const [status, setStatus] = useState(existing?.status === 'archived' ? 'archived' : 'active');
  const submit = (event: FormEvent) => { event.preventDefault(); change.run({ action: 'direction_save', direction: { ...(existing ? { id: existing.id } : {}), name, description, status: status === 'archived' ? 'archived' : 'active' } }); };
  return <><DialogTitle>{existing ? 'Направление услуг' : 'Новое направление'}</DialogTitle><DialogDescription>Направление объединяет несколько видов услуг.</DialogDescription>
    <form onSubmit={submit}>{change.error && <div className="form-error" role="alert">{change.error}</div>}
      <div className="form-grid">
        <label className="form-field full">Название *<input className="field-input" value={name} onChange={event => setName(event.target.value)} required maxLength={120} placeholder="Например, «Обучение»"/></label>
        <label className="form-field full">Описание<textarea className="field-input" value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} placeholder="Какие услуги входят в направление"/></label>
        <label className="form-field">Статус<select className="field-input" value={status} onChange={event => setStatus(event.target.value)}><option value="active">{catalogStatusNames.active}</option><option value="archived">{catalogStatusNames.archived}</option></select></label>
        {existing && <div className="form-field"><span>ID</span><span className="font-normal text-muted-foreground">№ {existing.number} · создано {fullDate(existing.created_at)} · изменено {fullDate(existing.updated_at)}</span></div>}
      </div>
      <div className="form-footer"><Button type="button" variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" disabled={change.pending}>{change.pending && <LoaderCircle className="animate-spin"/>}Сохранить</Button></div>
    </form></>;
}

function ServiceDialog({ form, directions, canEdit, onClose }: { form: ServiceForm; directions: ServiceDirection[]; canEdit: boolean; onClose: () => void }) {
  const existing = form.service; const change = useCatalogChange(onClose);
  const [kind, setKind] = useState<'training' | 'other'>(existing ? (existing.kind === 'training' ? 'training' : 'other') : 'training');
  const [directionId, setDirectionId] = useState(form.directionId); const [name, setName] = useState(existing?.name ?? ''); const [description, setDescription] = useState(existing?.description ?? '');
  const [price, setPrice] = useState(existing ? String(existing.price) : ''); const [currency, setCurrency] = useState(existing?.currency ?? 'Рубль'); const [unit, setUnit] = useState(existing?.unit ?? 'Человек');
  const [hours, setHours] = useState(existing?.hours ? String(existing.hours) : ''); const [issued, setIssued] = useState<string[]>(existing?.issued_documents ?? []);
  const [characteristics, setCharacteristics] = useState<Characteristic[]>(() => parseCharacteristics(existing?.characteristics)); const [status, setStatus] = useState(existing?.status === 'archived' ? 'archived' : 'active');
  // An archived direction stays visible on the cards that already use it, but cannot be picked for another service.
  const options = directions.filter(direction => direction.status === 'active' || direction.id === existing?.direction_id);
  const switchKind = (next: 'training' | 'other') => { setKind(next); if (unit === 'Человек' || unit === 'Услуга' || unit === '') setUnit(next === 'training' ? 'Человек' : 'Услуга'); };
  const submit = (event: FormEvent) => { event.preventDefault();
    const base = { ...(existing ? { id: existing.id } : {}), direction_id: directionId, name, description, price, currency, unit, characteristics, status: status === 'archived' ? 'archived' as const : 'active' as const };
    change.run({ action: 'service_save', service: kind === 'training' ? { kind, ...base, hours, issued_documents: issued as (typeof issuedDocumentOptions)[number][] } : { kind, ...base } });
  };
  return <><DialogTitle>{existing ? 'Карточка услуги' : 'Новая услуга'}</DialogTitle><DialogDescription>{existing ? `ID № ${existing.number} · изменено ${fullDate(existing.updated_at)}` : 'Услугу можно будет добавить в предложение или договор.'}</DialogDescription>
    <form onSubmit={submit}>{change.error && <div className="form-error" role="alert">{change.error}</div>}
      <fieldset disabled={!canEdit} className="form-grid min-w-0">
        <label className="form-field">Вид карточки *<select className="field-input" value={kind} onChange={event => switchKind(event.target.value === 'training' ? 'training' : 'other')}><option value="training">{kindNames.training}</option><option value="other">{kindNames.other}</option></select></label>
        <label className="form-field">Направление *<select className="field-input" value={directionId} onChange={event => setDirectionId(event.target.value)} required><option value="">Не выбрано</option>{options.map(direction => <option key={direction.id} value={direction.id}>{direction.name}{direction.status === 'archived' ? ' (в архиве)' : ''}</option>)}</select></label>
        <label className="form-field full">Название *<input className="field-input" value={name} onChange={event => setName(event.target.value)} required maxLength={250}/></label>
        <label className="form-field full">Описание<textarea className="field-input" value={description} onChange={event => setDescription(event.target.value)} maxLength={3000} placeholder="Содержание и результат услуги"/></label>
        <label className="form-field">{kind === 'training' ? 'Базовая цена за 1 слушателя *' : 'Базовая цена *'}<input className="field-input" type="number" min={0} step="0.01" value={price} onChange={event => setPrice(event.target.value)} required/></label>
        <label className="form-field">Валюта *<input className="field-input" value={currency} onChange={event => setCurrency(event.target.value)} required maxLength={40}/></label>
        <label className="form-field">Единица измерения<input className="field-input" value={unit} onChange={event => setUnit(event.target.value)} maxLength={40}/></label>
        {kind === 'training' && <label className="form-field">Кол-во часов *<input className="field-input" type="number" min={1} step={1} value={hours} onChange={event => setHours(event.target.value)} required/></label>}
        {kind === 'training' && <div className="form-field full" role="group" aria-label="Выдаваемый документ"><span>Выдаваемый документ * <span className="font-normal text-muted-foreground">(можно выбрать несколько)</span></span><div className="check-list">{issuedDocumentOptions.map(option => <label key={option}><input type="checkbox" checked={issued.includes(option)} onChange={event => setIssued(event.target.checked ? [...issued, option] : issued.filter(item => item !== option))}/>{option}</label>)}</div></div>}
        <label className="form-field">Статус<select className="field-input" value={status} onChange={event => setStatus(event.target.value)}><option value="active">{catalogStatusNames.active}</option><option value="archived">{catalogStatusNames.archived}</option></select></label>
        <div className="form-subtitle">Характеристики</div>
        <div className="form-field full">
          {characteristics.length === 0 && <span className="font-normal text-muted-foreground">Характеристик пока нет.</span>}
          {characteristics.map((item, index) => <div className="characteristic-row" key={index}><input className="field-input" aria-label={`Название характеристики ${index + 1}`} placeholder="Название, например «Форма обучения»" value={item.name} required maxLength={120} onChange={event => setCharacteristics(characteristics.map((row, i) => i === index ? { ...row, name: event.target.value } : row))}/><input className="field-input" aria-label={`Значение характеристики ${index + 1}`} placeholder="Значение" value={item.value} maxLength={500} onChange={event => setCharacteristics(characteristics.map((row, i) => i === index ? { ...row, value: event.target.value } : row))}/>{canEdit && <Button type="button" variant="ghost" size="icon" title={`Удалить характеристику ${index + 1}`} onClick={() => setCharacteristics(characteristics.filter((_, i) => i !== index))}><Trash2 size={14}/></Button>}</div>)}
          {canEdit && <Button type="button" variant="outline" size="sm" className="mt-2 self-start" onClick={() => setCharacteristics([...characteristics, { name: '', value: '' }])}><Plus/>Добавить характеристику</Button>}
        </div>
      </fieldset>
      <div className="form-footer"><Button type="button" variant="outline" onClick={onClose}>{canEdit ? 'Отмена' : 'Закрыть'}</Button>{canEdit && <Button type="submit" disabled={change.pending}>{change.pending && <LoaderCircle className="animate-spin"/>}Сохранить</Button>}</div>
    </form></>;
}
