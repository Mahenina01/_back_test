import React from 'react';

import { cx } from '../../lib/format';

// Tableau lisible sur ordinateur, transformé en liste de cartes sur mobile et tablette.
// columns: [{ key, header, render(row), className, mobile: false pour masquer }]
export default function DataList({ columns, rows, rowKey = (row) => row.id, empty, onRowClick, caption, mobileTitle }) {
  if (!rows.length) return empty || null;
  return (
    <>
      <div className="relative hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-body">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-line">
              {columns.map((column) => (
                <th key={column.key} scope="col" className={cx('whitespace-nowrap px-4 py-2.5 text-caption font-medium uppercase tracking-wide text-ink-soft', column.className)}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={cx(onRowClick && 'cursor-pointer hover:bg-surface-muted')}>
                {columns.map((column) => (
                  <td key={column.key} className={cx('px-4 py-3 align-middle', column.className)}>{column.render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line lg:hidden">
        {rows.map((row) => (
          <li key={rowKey(row)} className={cx('px-4 py-3', onRowClick && 'cursor-pointer active:bg-surface-muted')} onClick={onRowClick ? () => onRowClick(row) : undefined}>
            {mobileTitle && <div className="mb-1.5">{mobileTitle(row)}</div>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {columns.filter((column) => column.mobile !== false).map((column) => (
                <React.Fragment key={column.key}>
                  <dt className="text-caption text-ink-soft">{column.header}</dt>
                  <dd className="min-w-0 text-right text-body text-ink">{column.render(row)}</dd>
                </React.Fragment>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
