import React from 'react';
import { DIET } from './format';

export function DietMark({ diet }) {
  if (diet === 'unspecified') return null;
  return <span className={`diet-mark ${diet === 'veg' ? '' : diet === 'egg' ? 'gk-egg' : 'non-veg'}`} role="img" aria-label={DIET[diet]} />;
}
