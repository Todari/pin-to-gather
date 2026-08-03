/** @jsxImportSource @emotion/react */
import {css} from '@emotion/react';
import {useTheme} from '@theme/DesignProvider';

export const Header = () => {
  useTheme();

  return <header css={css({width: '100vw', position: 'fixed', top: 0, left: 0, right: 0})}></header>;
};

export default Header;
