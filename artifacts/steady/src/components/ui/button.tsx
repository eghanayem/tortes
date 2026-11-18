import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-all duration-200 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0' +
    ' hover-elevate active-elevate-2',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border border-primary-border shadow-sm hover:brightness-105 disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none',
        destructive:
          'bg-destructive text-destructive-foreground shadow-sm border border-destructive-border disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none',
        outline:
          'border border-input bg-card text-foreground shadow-sm hover:bg-muted hover:border-muted-foreground/40',
        secondary:
          'border border-secondary-border bg-secondary text-secondary-foreground hover:brightness-[0.98]',
        ghost: 'border border-transparent hover:bg-muted',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // @replit changed sizes
        default: 'min-h-10 px-4 py-2',
        sm: 'min-h-8 rounded-lg px-3 text-xs',
        lg: 'min-h-11 rounded-xl px-8',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
