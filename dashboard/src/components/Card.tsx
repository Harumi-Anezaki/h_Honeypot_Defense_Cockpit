import { useState, type ReactNode } from 'react';

interface CardProps {
  title: string;
  note?: string;
  className: string;
  actions?: ReactNode;
  /** The same data as a table, for readers who cannot use the chart. */
  table?: ReactNode;
  children: ReactNode;
}

export function Card({ title, note, className, actions, table, children }: CardProps) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`card ${className}`}>
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <div className="card-actions">
          {actions}
          {table && (
            <button type="button" onClick={() => setAsTable(!asTable)}>
              {asTable ? 'グラフで見る' : '表で見る'}
            </button>
          )}
        </div>
      </div>
      {asTable ? <div className="table-view">{table}</div> : children}
    </section>
  );
}
