/** Esqueleto com o formato da agenda, para a página não pular quando os dados chegam. */
export function AgendaSkeleton() {
  return (
    <div aria-hidden className="animate-pulse overflow-hidden rounded-lg border border-rule bg-surface">
      <div className="grid grid-cols-[4.5rem_repeat(3,1fr)] border-b border-rule">
        <div />
        {[0, 1, 2].map((column) => (
          <div key={column} className="border-l border-rule px-3 py-2.5">
            <div className="h-3.5 w-20 rounded bg-rule" />
            <div className="mt-2 h-3 w-32 rounded bg-rule/70" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[4.5rem_repeat(3,1fr)]">
        <div className="grid gap-[34px] px-3 py-3">
          {Array.from({ length: 8 }, (_, row) => (
            <div key={row} className="ml-auto h-3.5 w-10 rounded bg-rule" />
          ))}
        </div>
        {[[1, 4], [0, 3, 6], [2, 5]].map((blocks, column) => (
          <div key={column} className="relative border-l border-rule">
            {blocks.map((row) => (
              <div
                key={row}
                className="absolute inset-x-1 h-11 rounded-md bg-rule/70"
                style={{ top: 12 + row * 48 }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
