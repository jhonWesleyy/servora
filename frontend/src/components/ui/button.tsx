import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-on-brand hover:bg-brand/90',
        secondary: 'border border-rule-strong bg-surface text-ink hover:bg-paper',
        ghost: 'text-graphite hover:bg-ink/5 hover:text-ink',
        danger: 'bg-danger text-on-danger hover:bg-danger/90',
        // Ação em texto alinhada aos campos do formulário (sem espaçamento horizontal).
        link: 'h-auto px-0 text-brand-fg underline-offset-4 hover:underline',
      },
      size: {
        md: 'h-9 px-3.5',
        sm: 'h-8 px-2.5 text-[13px]',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

/** Botão padrão; com `asChild` empresta o visual a um link (`<a>` ou `<Link>`). */
export function Button({ className, variant, size, asChild = false, type = 'button', ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button'
  return (
    <Component
      type={asChild ? undefined : type}
      // Botões do tipo link não têm tamanho: ficam rentes ao texto ao redor.
      className={cn(buttonVariants({ variant, size: variant === 'link' ? null : size }), className)}
      {...props}
    />
  )
}
