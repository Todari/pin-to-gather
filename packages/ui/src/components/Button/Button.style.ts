import {css} from '@emotion/react';
import {Theme} from '@theme/theme.type';

import {ButtonStyleProps, ButtonSize, ButtonVariants, ButtonDisplay} from './Button.type';
import {setDarker, setLighter} from '@utils/colors';

export const buttonContentStyle = css({
  display: 'flex',
  width: '100%',
  justifyContent: 'center',
  alignItems: 'center',
});

export const buttonStyle = (props: Required<ButtonStyleProps>) => {
  return css([
    buttonDefaultStyle(props.display),
    buttonSizeStyle(props.buttonSize),
    buttonVariantsStyle(props.variants, props.theme),
  ]);
};

const buttonDefaultStyle = (display: ButtonDisplay) =>
  css({
    display: display === 'full' ? 'flex' : 'block',
    width: display === 'full' ? '100%' : 'auto',
    justifyContent: 'center',
    alignItems: 'center',
    lineHeight: '1',
    border: '2px solid currentColor',
    boxShadow: '4px 4px 0 #13221D',
    transition: 'transform 120ms ease, box-shadow 120ms ease, background 120ms ease',
    whiteSpace: 'nowrap',

    '&:disabled': {
      opacity: 0.45,
      boxShadow: '2px 2px 0 #13221D',
    },
    '&:focus-visible': {
      outline: '3px solid #4BE0B5',
      outlineOffset: '3px',
    },
    ':not(:disabled):hover': {
      transform: 'translate(-1px, -1px)',
      boxShadow: '5px 5px 0 #13221D',
    },
    ':not(:disabled):active': {
      transform: 'translate(3px, 3px)',
      boxShadow: '1px 1px 0 #13221D',
    },
  });

const hoverAndActiveStyle = (color: string) =>
  css({
    ':not(:disabled)': {
      '&:hover': {
        background: setLighter(color, 0.15),
      },
      '&:active': {
        background: setDarker(color, 0.15),
      },
    },
  });

const buttonSizeStyle = (buttonSize: ButtonSize) => {
  const style = {
    sm: css({
      padding: '0.5rem 0.75rem',
      borderRadius: '0.625rem',
      fontSize: '0.75rem',
      fontWeight: '800',
    }),
    md: css({
      padding: '0.75rem 1rem',
      borderRadius: '0.75rem',
      fontSize: '1rem',
      fontWeight: '800',
    }),
    lg: css({
      padding: '1rem 1.25rem',
      borderRadius: '0.875rem',
      fontSize: '1.25rem',
      fontWeight: '800',
    }),
  };

  return style[buttonSize];
};

const buttonVariantsStyle = (variants: ButtonVariants, theme: Theme) => {
  const style = {
    primary: [
      css({
        background: theme.colors.primary,
        color: theme.colors.onPrimary,
        borderColor: theme.colors.black,
      }),
      hoverAndActiveStyle(theme.colors.primary),
    ],
    secondary: [
      css({
        background: theme.colors.secondary,
        color: theme.colors.onSecondary,
        borderColor: theme.colors.black,
      }),
      hoverAndActiveStyle(theme.colors.secondary),
    ],
    ghost: [
      css({
        background: theme.colors.white,
        color: theme.colors.black,
        borderColor: theme.colors.black,
      }),
      hoverAndActiveStyle(theme.colors.white),
    ],
  };

  return style[variants];
};
