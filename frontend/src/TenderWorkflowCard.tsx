import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || '';
type Row = Record<string, any>;
const formatMoney = (value: unknown) => `${Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
const stepNames: Record<string, string> = { complete: 'Есть данные', in_progress: 'В работе', not_started: 'Пока нет записей' };

export default function TenderWorkflowCard({ tenderId }: { tenderId: string }) {
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    setBusy(true); setError('');
    fetch(`${API}/api/v1/workflow/tenders/${tenderId}`, { credentials: 'include' })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.detail || 'Не удалось загрузить карточку сделки');
        if (active) setData(payload);
      })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить карточку сделки'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [tenderId]);

  if (busy) return <div className="delivery-history"><p>Собираем связанные записи…</p></div>;
  if (error) return <div className="message error-notice" role="alert">{error}</div>;
  if (!data) return null;

  return <div className="tender-workflow" aria-label="Сквозная карточка сделки">
    <div className="delivery-history">
      <h3>Сквозная карточка сделки</h3>
      <p><b>{data.tender.tender_number} · {data.tender.customer_name}</b><br />{data.tender.subject} · начальная цена {formatMoney(data.tender.initial_price)}</p>
      <div className="workflow-steps">{data.milestones.map((step: Row) => <article key={step.key} className={`workflow-step workflow-${step.status}`}><b>{step.label}</b><small>{stepNames[step.status] || step.status}</small></article>)}</div>
    </div>

    <div className="delivery-history"><h3>Позиции и запросы поставщикам</h3>
      {data.positions.length === 0 ? <p>В тендере пока нет позиций.</p> : data.positions.map((position: Row) => <article key={position.id}><b>{position.line_number}. {position.item_name}</b><span>План: {position.quantity} {position.unit} · цена закупки в тендере: {position.estimated_unit_price ? formatMoney(position.estimated_unit_price) : 'не указана'}</span></article>)}
      {data.sourcing.length === 0 ? <p>Связанных запросов поставщикам пока нет.</p> : data.sourcing.map((rfq: Row) => <article key={rfq.id}><b>Запрос {rfq.rfq_number} · {rfq.title}</b><span>Статус: {rfq.status} · предложений: {rfq.offers.length}</span>
        {rfq.offers.map((offer: Row) => <small key={offer.id}>{offer.supplier_name} · {offer.is_current ? 'актуальная версия' : 'предыдущая версия'} · {offer.review_status === 'confirmed' ? 'проверено' : offer.review_status} · {formatMoney(offer.total_with_declared_delivery_and_vat)}{!offer.vat_is_fully_known ? ' · НДС не подтверждён' : ''}{rfq.lines.some((line: Row) => line.selected_offer_id === offer.id) ? ' · выбран по позиции' : ''}</small>)}
      </article>)}
    </div>

    <div className="delivery-history"><h3>Закупки и поступления</h3>
      {data.procurement_orders.length === 0 ? <p>Закупка по этому тендеру ещё не создана.</p> : data.procurement_orders.map((order: Row) => <article key={order.id}><b>{order.order_number} · {order.supplier_name}</b><span>{formatMoney(order.total_amount)} · {order.status === 'authorized' ? 'согласована' : order.status === 'draft' ? 'черновик' : order.status}</span>
        {order.lines.map((line: Row) => <small key={line.id}>{line.item_name}: заказано {line.quantity}, получено {line.received_quantity}, принято {line.accepted_quantity}, брак {line.defective_quantity} {line.unit}</small>)}
      </article>)}
      {data.procurement_orders.length > 0 && <p className="history-meta">Закупки связаны на уровне запроса поставщику. Если в запросе были позиции нескольких тендеров, строки и сумма заказа показаны целиком: распределение по тендерам в системе не хранится.</p>}
      {data.receipts.map((receipt: Row) => <article key={receipt.id}><b>Поступление {receipt.receipt_number}</b>{receipt.lines.map((line: Row, index: number) => <small key={`${receipt.id}-${index}`}>{line.item_name}: принято {line.accepted_quantity}, брак {line.defective_quantity}{line.batch_number ? ` · партия ${line.batch_number}` : ''}</small>)}</article>)}
    </div>

    <div className="delivery-history"><h3>Остаток, резервы и отгрузки</h3>
      {data.warehouse.batches.length === 0 ? <p>Складских партий по связанным закупкам пока нет.</p> : data.warehouse.batches.map((batch: Row) => <article key={batch.id}><b>{batch.item_name} · {batch.batch_number}</b><span>Принято: {batch.quantity_received} {batch.unit} · физический остаток: {batch.quantity_balance} {batch.unit}</span></article>)}
      {data.warehouse.reservations.map((reservation: Row) => <article key={reservation.id}><b>Резерв {reservation.reference} · {reservation.status}</b><span>{reservation.lines.map((line: Row) => `${line.batch_number}: зарезервировано ${line.quantity}, отгружено ${line.quantity_shipped}, осталось ${line.quantity_remaining}`).join(' · ')}</span></article>)}
      {data.warehouse.shipments.length === 0 ? <p>Отгрузок по связанным резервам пока нет.</p> : data.warehouse.shipments.map((shipment: Row) => <article key={shipment.id}><b>Отгрузка {shipment.shipment_number} · {shipment.status}</b><span>{shipment.lines.map((line: Row) => `${line.item_name}: ${line.quantity} ${line.batch_number}`).join(' · ')}</span>{shipment.delivery && <small>Доставка: план {shipment.delivery.planned_cost ? formatMoney(shipment.delivery.planned_cost) : 'не указан'}, факт {shipment.delivery.actual_cost ? formatMoney(shipment.delivery.actual_cost) : 'ещё не внесён'}</small>}</article>)}
    </div>

    <div className="delivery-history"><h3>Финансовые записи</h3>{!data.finance.available ? <p>Финансовые суммы доступны только директору и бухгалтеру.</p> : <>
      <p>Подтверждённые поступления: {formatMoney(data.finance.confirmed_receipts)} · платежи: {formatMoney(data.finance.confirmed_payments)}</p>
      {data.finance.movements.map((movement: Row) => <article key={movement.id}><b>{movement.movement_number} · {movement.kind === 'payment' ? 'платёж' : 'поступление'}</b><span>{formatMoney(movement.amount)} · {movement.counterparty_name} · {movement.status}</span></article>)}
      {data.finance.obligations.map((item: Row) => <article key={item.id}><b>{item.obligation_number} · {item.side === 'payable' ? 'к оплате' : 'к получению'}</b><span>{formatMoney(item.amount)} · {item.counterparty_name} · срок {new Date(item.due_date).toLocaleDateString('ru-RU')}</span></article>)}
      {data.finance.movements.length === 0 && data.finance.obligations.length === 0 && <p>Связанных финансовых записей пока нет.</p>}
    </>}
    </div>

    {!data.document_linking_supported && <div className="demo-banner">Документы пока не связаны с карточкой сделки: они доступны в общем разделе «Документы».</div>}
    <p className="history-meta">Карточка только читает записи. Статусы меняются в соответствующих разделах и не создаются просмотром этой страницы.</p>
  </div>;
}
