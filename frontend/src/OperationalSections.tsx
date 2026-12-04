import { FormEvent, useCallback, useEffect, useState } from 'react';

type Section = 'orders' | 'warehouse' | 'finance' | 'counterparties' | 'documents' | 'tasks';
type Props = { section: Section; csrfHeaders: () => Record<string, string> };
type Row = Record<string, any>;

const API = import.meta.env.VITE_API_URL || '';
const money = (value: unknown) => `${Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;

export default function OperationalSections({ section, csrfHeaders }: Props) {
  const [orders, setOrders] = useState<Row[]>([]);
  const [stock, setStock] = useState<Row[]>([]);
  const [reservations, setReservations] = useState<Row[]>([]);
  const [movements, setMovements] = useState<Row[]>([]);
  const [financeSummary, setFinanceSummary] = useState<Row | null>(null);
  const [counterparties, setCounterparties] = useState<Row[]>([]);
  const [documents, setDocuments] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [orderForm, setOrderForm] = useState({ order_number: '', supplier_name: '', item_name: '', quantity: '1', unit: 'шт.', unit_price: '' });
  const [reservationForm, setReservationForm] = useState({ batch_id: '', reference: '', reason: '', quantity: '1' });
  const [financeForm, setFinanceForm] = useState({ movement_number: '', kind: 'payment', amount: '', movement_date: new Date().toISOString().slice(0, 10), counterparty_name: '', purpose: '' });
  const [counterpartyForm, setCounterpartyForm] = useState({ kind: 'supplier', legal_name: '', inn: '', phone: '', email: '' });
  const [documentForm, setDocumentForm] = useState({ title: '', file: null as File | null });

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(`${API}${path}`, { credentials: 'include', ...init,
      headers: { ...(init?.body instanceof File ? {} : { 'Content-Type': 'application/json' }), ...csrfHeaders(), ...(init?.headers || {}) } });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.detail || `Запрос не выполнен (${response.status})`);
    return data;
  }, [csrfHeaders]);

  const refresh = useCallback(async () => {
    setBusy(true); setError('');
    try {
      if (section === 'orders') setOrders(await request('/api/v1/procurement/orders'));
      if (section === 'warehouse') {
        const [available, active] = await Promise.all([request('/api/v1/warehouse/availability'), request('/api/v1/warehouse/reservations?status=active')]);
        setStock(available); setReservations(active);
        setReservationForm(value => ({ ...value, batch_id: available.find((item: Row) => Number(item.available_quantity) > 0)?.batch_id || '' }));
      }
      if (section === 'finance') {
        const [list, summary] = await Promise.all([request('/api/v1/finance/movements'), request('/api/v1/finance/summary')]);
        setMovements(list); setFinanceSummary(summary);
      }
      if (section === 'counterparties') setCounterparties(await request('/api/v1/counterparties'));
      if (section === 'documents') setDocuments(await request('/api/v1/documents'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось загрузить раздел'); }
    finally { setBusy(false); }
  }, [request, section]);

  useEffect(() => { setMessage(''); void refresh(); }, [refresh]);

  async function submit(e: FormEvent, path: string, body: Row, success: string) {
    e.preventDefault(); setBusy(true); setMessage(''); setError('');
    try { await request(path, { method: 'POST', body: JSON.stringify(body) }); setMessage(success); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось сохранить запись'); }
    finally { setBusy(false); }
  }

  async function uploadDocument(e: FormEvent) {
    e.preventDefault();
    if (!documentForm.file) { setError('Выберите файл.'); return; }
    setBusy(true); setMessage(''); setError('');
    try {
      const query = new URLSearchParams({ title: documentForm.title, document_kind: 'other' });
      const response = await fetch(`${API}/api/v1/documents?${query}`, { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': documentForm.file.type || 'application/octet-stream', 'X-File-Name': documentForm.file.name, ...csrfHeaders() }, body: documentForm.file });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.detail || `Загрузка не выполнена (${response.status})`);
      setDocumentForm({ title: '', file: null }); setMessage('Документ загружен.'); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось загрузить документ'); }
    finally { setBusy(false); }
  }

  async function downloadDocument(doc: Row, version: Row) {
    setError('');
    try {
      const response = await fetch(`${API}/api/v1/documents/${doc.id}/versions/${version.id}/download`, { credentials: 'include' });
      if (!response.ok) { const data = await response.json().catch(() => null); throw new Error(data?.detail || `Скачивание не выполнено (${response.status})`); }
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = version.original_filename; link.click(); URL.revokeObjectURL(url);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось скачать файл'); }
  }

  const title: Record<Section, string> = { orders: 'Заказы и закупки', warehouse: 'Склад', finance: 'Финансы', counterparties: 'Контрагенты', documents: 'Документы', tasks: 'Задачи' };
  const header = <div className="welcome"><div><div className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</div><h2>{title[section]}</h2><p>Данные загружаются из рабочего пространства текущей компании.</p></div>{section !== 'tasks' && <button className="secondary" type="button" onClick={() => void refresh()} disabled={busy}>{busy ? 'Обновляем…' : 'Обновить'}</button>}</div>;
  const feedback = <>{message && <div className="message delivery-notice" role="status">{message}</div>}{error && <div className="message error-notice" role="alert">{error}</div>}</>;

  if (section === 'tasks') return <div className="delivery-page">{header}<div className="demo-banner">Раздел задач пока не подключён: в текущем API нет операций для создания и просмотра задач. Другие разделы доступны.</div></div>;
  if (section === 'orders') return <div className="delivery-page">{header}{feedback}
    <form className="delivery-form" onSubmit={e => void submit(e, '/api/v1/procurement/orders', { order_number: orderForm.order_number, supplier_name: orderForm.supplier_name, lines: [{ item_name: orderForm.item_name, quantity: orderForm.quantity, unit: orderForm.unit, unit_price: orderForm.unit_price }] }, 'Черновик закупки создан. Для согласования требуется отдельное решение.') }>
      <h3>Создать черновик закупки</h3><p>Сумма заказа рассчитывается сервером. Создание записи не отправляет заказ поставщику.</p>
      <div className="delivery-fields"><label>Номер заказа<input required maxLength={40} value={orderForm.order_number} onChange={e => setOrderForm(v => ({ ...v, order_number: e.target.value }))} /></label><label>Поставщик<input required minLength={2} maxLength={200} value={orderForm.supplier_name} onChange={e => setOrderForm(v => ({ ...v, supplier_name: e.target.value }))} /></label><label>Позиция<input required minLength={2} maxLength={300} value={orderForm.item_name} onChange={e => setOrderForm(v => ({ ...v, item_name: e.target.value }))} /></label><label>Количество<input required type="number" min="0.001" step="0.001" value={orderForm.quantity} onChange={e => setOrderForm(v => ({ ...v, quantity: e.target.value }))} /></label><label>Единица<input required value={orderForm.unit} onChange={e => setOrderForm(v => ({ ...v, unit: e.target.value }))} /></label><label>Цена за единицу, ₽<input required type="number" min="0" step="0.01" value={orderForm.unit_price} onChange={e => setOrderForm(v => ({ ...v, unit_price: e.target.value }))} /></label></div><button className="primary delivery-submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Создать черновик'}</button>
    </form><div className="delivery-history"><h3>Заказы поставщикам</h3>{busy ? <p>Загрузка…</p> : orders.length ? orders.map(order => <article key={order.id}><b>{order.order_number} · {order.supplier_name}</b><span>{money(order.total_amount)} · {order.currency}</span><small>Статус: {order.status === 'draft' ? 'Черновик' : order.status === 'authorized' ? 'Согласован' : 'Отменён'}</small></article>) : <p>Заказов пока нет.</p>}</div>
  </div>;
  if (section === 'warehouse') return <div className="delivery-page">{header}{feedback}
    <form className="delivery-form" onSubmit={e => void submit(e, '/api/v1/warehouse/reservations', { reference: reservationForm.reference, reason: reservationForm.reason, lines: [{ stock_batch_id: reservationForm.batch_id, quantity: reservationForm.quantity }] }, 'Резерв создан. Физический остаток не изменён.') }><h3>Создать резерв</h3><div className="delivery-fields"><label>Партия<select required value={reservationForm.batch_id} onChange={e => setReservationForm(v => ({ ...v, batch_id: e.target.value }))}><option value="">Выберите доступную партию</option>{stock.filter(batch => Number(batch.available_quantity) > 0).map(batch => <option key={batch.batch_id} value={batch.batch_id}>{batch.item_name} · {batch.batch_number} · доступно {batch.available_quantity} {batch.unit}</option>)}</select></label><label>Основание / заказ<input required maxLength={160} value={reservationForm.reference} onChange={e => setReservationForm(v => ({ ...v, reference: e.target.value }))} /></label><label>Причина<input required maxLength={1000} value={reservationForm.reason} onChange={e => setReservationForm(v => ({ ...v, reason: e.target.value }))} /></label><label>Количество<input required type="number" min="0.001" step="0.001" value={reservationForm.quantity} onChange={e => setReservationForm(v => ({ ...v, quantity: e.target.value }))} /></label></div><button className="primary delivery-submit" disabled={busy || !stock.some(batch => Number(batch.available_quantity) > 0)}>{busy ? 'Сохраняем…' : 'Зарезервировать'}</button></form>
    <div className="delivery-history"><h3>Доступный остаток</h3>{stock.length ? stock.map(batch => <article key={batch.batch_id}><b>{batch.item_name} · {batch.batch_number}</b><span>Физически: {batch.physical_quantity} {batch.unit} · зарезервировано: {batch.reserved_quantity} {batch.unit}</span><small>Доступно: {batch.available_quantity} {batch.unit} · {batch.location || 'место не указано'}</small></article>) : <p>Складских партий пока нет.</p>}</div>
    <div className="delivery-history"><h3>Активные резервы</h3>{reservations.length ? reservations.map(item => <article key={item.id}><b>{item.reference}</b><span>{item.reason}</span><small>{item.lines.map((line: Row) => `${line.item_name}: осталось ${line.quantity_remaining} ${line.unit}`).join(' · ')}</small></article>) : <p>Активных резервов пока нет.</p>}</div>
  </div>;
  if (section === 'finance') return <div className="delivery-page">{header}{feedback}<div className="kpis"><article className="kpi"><span>Поступления подтверждены</span><strong>{money(financeSummary?.confirmed_receipts)}</strong></article><article className="kpi"><span>Платежи подтверждены</span><strong>{money(financeSummary?.confirmed_payments)}</strong></article><article className="kpi"><span>Чистый поток</span><strong>{money(financeSummary?.net_cash_flow)}</strong></article></div><div className="demo-banner">Это оперативный реестр, не бухгалтерская отчётность. Новая запись создаётся как черновик и не изменяет подтверждённые итоги.</div>
    <form className="delivery-form" onSubmit={e => void submit(e, '/api/v1/finance/movements', { movement_number: financeForm.movement_number, kind: financeForm.kind, amount: financeForm.amount, movement_date: `${financeForm.movement_date}T12:00:00`, counterparty_name: financeForm.counterparty_name, purpose: financeForm.purpose }, 'Черновик финансовой операции создан.') }><h3>Добавить черновик операции</h3><div className="delivery-fields"><label>Номер<input required maxLength={60} value={financeForm.movement_number} onChange={e => setFinanceForm(v => ({ ...v, movement_number: e.target.value }))} /></label><label>Тип<select value={financeForm.kind} onChange={e => setFinanceForm(v => ({ ...v, kind: e.target.value }))}><option value="payment">Платёж</option><option value="receipt">Поступление</option></select></label><label>Сумма, ₽<input required type="number" min="0.01" step="0.01" value={financeForm.amount} onChange={e => setFinanceForm(v => ({ ...v, amount: e.target.value }))} /></label><label>Дата<input required type="date" value={financeForm.movement_date} onChange={e => setFinanceForm(v => ({ ...v, movement_date: e.target.value }))} /></label><label>Контрагент<input required minLength={2} maxLength={200} value={financeForm.counterparty_name} onChange={e => setFinanceForm(v => ({ ...v, counterparty_name: e.target.value }))} /></label><label>Назначение<input maxLength={1000} value={financeForm.purpose} onChange={e => setFinanceForm(v => ({ ...v, purpose: e.target.value }))} /></label></div><button className="primary delivery-submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Создать черновик'}</button></form>
    <div className="delivery-history"><h3>Операции</h3>{movements.length ? movements.map(item => <article key={item.id}><b>{item.movement_number} · {item.kind === 'payment' ? 'Платёж' : 'Поступление'}</b><span>{money(item.amount)} · {item.counterparty_name}</span><small>{new Date(item.movement_date).toLocaleDateString('ru-RU')} · {item.status === 'confirmed' ? 'Подтверждено' : item.status === 'cancelled' ? 'Отменено' : 'Черновик'}</small></article>) : <p>Операций пока нет.</p>}</div>
  </div>;
  if (section === 'counterparties') return <div className="delivery-page">{header}{feedback}<form className="delivery-form" onSubmit={e => void submit(e, '/api/v1/counterparties', { kind: counterpartyForm.kind, legal_name: counterpartyForm.legal_name, inn: counterpartyForm.inn || null, phone: counterpartyForm.phone || null, email: counterpartyForm.email || null }, 'Контрагент добавлен.') }><h3>Добавить контрагента</h3><div className="delivery-fields"><label>Тип<select value={counterpartyForm.kind} onChange={e => setCounterpartyForm(v => ({ ...v, kind: e.target.value }))}><option value="supplier">Поставщик</option><option value="customer">Заказчик</option><option value="both">Поставщик и заказчик</option></select></label><label>Юридическое наименование<input required minLength={2} maxLength={250} value={counterpartyForm.legal_name} onChange={e => setCounterpartyForm(v => ({ ...v, legal_name: e.target.value }))} /></label><label>ИНН<input inputMode="numeric" pattern="\d{10}(\d{2})?" value={counterpartyForm.inn} onChange={e => setCounterpartyForm(v => ({ ...v, inn: e.target.value }))} /></label><label>Телефон<input maxLength={40} value={counterpartyForm.phone} onChange={e => setCounterpartyForm(v => ({ ...v, phone: e.target.value }))} /></label><label>Email<input type="email" maxLength={320} value={counterpartyForm.email} onChange={e => setCounterpartyForm(v => ({ ...v, email: e.target.value }))} /></label></div><button className="primary delivery-submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Добавить'}</button></form><div className="delivery-history"><h3>Справочник</h3>{counterparties.length ? counterparties.map(item => <article key={item.id}><b>{item.legal_name}</b><span>{item.kind === 'supplier' ? 'Поставщик' : item.kind === 'customer' ? 'Заказчик' : 'Поставщик и заказчик'}{item.inn ? ` · ИНН ${item.inn}` : ''}</span><small>{item.phone || ''}{item.email ? ` · ${item.email}` : ''} · {item.status === 'active' ? 'Активен' : 'Заблокирован'}</small></article>) : <p>Контрагентов пока нет.</p>}</div></div>;
  return <div className="delivery-page">{header}{feedback}<div className="demo-banner">Загружайте только синтетические файлы. Разрешены PDF, изображения и документы Office; максимальный размер — 25 МБ.</div><form className="delivery-form" onSubmit={e => void uploadDocument(e)}><h3>Загрузить документ</h3><div className="delivery-fields"><label>Название<input required minLength={2} maxLength={250} value={documentForm.title} onChange={e => setDocumentForm(v => ({ ...v, title: e.target.value }))} /></label><label>Файл<input required type="file" accept="application/pdf,image/jpeg,image/png,image/tiff,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,application/vnd.ms-excel" onChange={e => setDocumentForm(v => ({ ...v, file: e.target.files?.[0] || null }))} /></label></div><button className="primary delivery-submit" disabled={busy || !documentForm.file}>{busy ? 'Загружаем…' : 'Загрузить файл'}</button></form><div className="delivery-history"><h3>Документы компании</h3>{documents.length ? documents.map(doc => <article key={doc.id}><b>{doc.title}</b><span>{doc.document_kind} · {doc.status === 'active' ? 'Активен' : doc.status}</span>{doc.versions?.map((version: Row) => <small key={version.id}>Версия {version.version_number} · {version.original_filename} · {Math.ceil(version.size_bytes / 1024)} КБ <button type="button" className="choose-option" onClick={() => void downloadDocument(doc, version)}>Скачать</button></small>)}</article>) : <p>Документов пока нет.</p>}</div></div>;
}
