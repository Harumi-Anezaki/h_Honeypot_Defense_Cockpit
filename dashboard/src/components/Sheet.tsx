import { useRef, type ReactNode } from 'react';

interface SheetProps {
  title: string;
  /** The same data as a table: every value of a chart can also be read here. */
  children: ReactNode;
}

/** A "show as table" button and the panel it opens. */
export function Sheet({ title, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="quiet" aria-label={`${title}を表で見る`} onClick={() => dialog.current?.showModal()}>
        表で見る
      </button>
      <dialog
        ref={dialog}
        className="sheet"
        aria-label={title}
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className="sheet-body">
          <header>
            <h2>{title}</h2>
            <button type="button" className="quiet" onClick={() => dialog.current?.close()}>
              閉じる
            </button>
          </header>
          <div className="sheet-table">{children}</div>
        </div>
      </dialog>
    </>
  );
}
