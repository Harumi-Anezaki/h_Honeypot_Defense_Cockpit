import type { ReactNode } from 'react';

interface PanelProps {
  id?: string;
  title: string;
  note?: string;
  className: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function Panel({ id, title, note, className, actions, children }: PanelProps) {
  return (
    <section id={id} className={`panel ${className}`}>
      <header className="panel-head">
        <h2>{title}</h2>
        {note && <p>{note}</p>}
        {actions && <div className="panel-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
