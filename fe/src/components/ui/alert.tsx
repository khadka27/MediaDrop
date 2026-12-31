import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@mediadrop/ui';

const alertVariants = cva(
  'relative w-full rounded-lg border p-4 text-sm [&>svg~*]:pl-7 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface text-body [&>svg]:text-heading',
        info: 'border-primary/25 bg-primary/5 text-heading [&>svg]:text-primary',
        warning: 'border-warning/30 bg-warning/10 text-heading [&>svg]:text-warning',
        destructive: 'border-destructive/30 bg-destructive/10 text-heading [&>svg]:text-destructive',
        success: 'border-success/30 bg-success/10 text-heading [&>svg]:text-success',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, ...props }, ref) => (
  <div ref={ref} role="alert" className={cn(alertVariants({ variant }), className)} {...props} />
));
Alert.displayName = 'Alert';

export const AlertTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn('mb-1 font-semibold leading-none tracking-tight text-heading', className)}
    {...props}
  />
));
AlertTitle.displayName = 'AlertTitle';

export const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn('text-sm leading-relaxed text-body', className)} {...props} />
));
AlertDescription.displayName = 'AlertDescription';
