import React from 'react';
import { motion, useIsPresent, useReducedMotion } from 'framer-motion';
export { AnimatePresence } from 'framer-motion';

export default function Surface({ as = 'div', effect = 'fade', ...props }) {
    const present = useIsPresent();
    const reduced = useReducedMotion();
    const Element = motion[as];
    const drawer = effect === 'drawer' && !reduced;
    const hidden = drawer ? { opacity: 0, x: -16 } : { opacity: 0 };
    return <Element {...props} data-surface={effect} inert={present ? undefined : ''}
        initial={hidden} animate={drawer ? { opacity: 1, x: 0 } : { opacity: 1 }}
        transition={{ duration: reduced ? .12 : .24, ease: 'easeOut' }}
        exit={{ ...hidden, transition: { duration: reduced ? .09 : .16, ease: 'easeIn' } }}/>
}
