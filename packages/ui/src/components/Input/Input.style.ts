import {commonTransition, errorTextAnimationStyle, labelTextAnimationStyle} from '@components/style/animation';
import {css} from '@emotion/react';
import {InputSize, Theme} from '@pin-to-gather/ui';

export const inputLayoutStyle = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0.375rem',
  width: '100%',
});

export const labelLayoutStyle = css({
  display: 'flex',
  justifyContent: 'space-between',
  paddingInline: '0.5rem',
  margin: '0 0 0.375rem 0',
});

interface InputStyleProps {
  hasFocus: boolean;
  theme: Theme;
  hasError?: boolean;
  hasValue?: boolean;
  inputSize?: InputSize;
}

const borderStyle = ({theme, hasError, hasFocus}: InputStyleProps) =>
  css({
    boxShadow: hasError
      ? `4px 4px 0 ${theme.colors.black}, 0 0 0 3px ${theme.colors.errorContainer}`
      : hasFocus
        ? `4px 4px 0 ${theme.colors.black}, 0 0 0 3px ${theme.colors.secondary}`
        : `4px 4px 0 ${theme.colors.black}`,
  });

export const labelTextStyle = ({theme, hasError, hasFocus, hasValue = false}: InputStyleProps) =>
  css([
    {
      height: '1.125rem',
      color: hasError ? theme.colors.error : theme.colors.primary,
    },
    !hasFocus &&
      !hasValue && {
        transform: 'translate(0.25rem, 1rem)',
        scale: '1.5',
        opacity: '0',
      },
    labelTextAnimationStyle(hasFocus, hasValue),
  ]);

export const errorTextStyle = ({theme, hasError}: InputStyleProps) =>
  css([
    {
      height: '1.125rem',
      color: theme.colors.error,
    },
    errorTextAnimationStyle(hasError ?? false),
  ]);

export const inputBoxStyle = ({hasFocus, theme, hasError, inputSize = 'md'}: InputStyleProps) => {
  const sizeStyle = {
    sm: css({
      padding: '0.5rem 0.75rem',
      borderRadius: '0.625rem',
      fontSize: '0.75rem',
      fontWeight: '700',
    }),
    md: css({
      padding: '0.75rem 1rem',
      borderRadius: '0.75rem',
      fontSize: '1rem',
      fontWeight: '700',
    }),
    lg: css({
      padding: '1rem 1.25rem',
      borderRadius: '0.875rem',
      fontSize: '1.25rem',
      fontWeight: '800',
    }),
  };

  return css([
    {
      display: 'flex',
      justifyContent: 'space-between',
      gap: '1rem',
      background: theme.colors.grayContainer,
      border: `2px solid ${theme.colors.black}`,
    },
    sizeStyle[inputSize],
    borderStyle({hasFocus, theme, hasError}),
    commonTransition,
  ]);
};

export const inputStyle = ({theme, inputSize = 'md'}: InputStyleProps) => {
  const sizeStyle = {
    sm: css({
      height: '0.75rem',
    }),
    md: css({
      height: '1rem',
    }),
    lg: css({
      height: '1.25rem',
    }),
  };

  return css([
    {
      display: 'flex',
      width: '100%',
      color: theme.colors.black,

      '&::placeholder': {
        color: theme.colors.gray,
      },
    },
    sizeStyle[inputSize],
  ]);
};
