import { useEffect, useState } from 'react';
import { getBusinessTypes, subscribeOfflineApiCache } from '../services/api';
import { mergeBusinessTypes } from '../utils/businessTypes';

export function useBusinessTypes(fallbackCategories, language) {
  const [businessTypes, setBusinessTypes] = useState(fallbackCategories);

  useEffect(() => {
    let isCurrent = true;

    const load = () => {
      getBusinessTypes()
        .then((types) => {
          if (isCurrent && types.length) {
            setBusinessTypes(mergeBusinessTypes(types, fallbackCategories, language));
          }
        })
        .catch((error) => console.warn('Unable to load business types:', error?.message || error));
    };

    load();
    // The offline cache answers first with the old list, then refreshes: apply the fresh list when it arrives.
    const unsubscribe = subscribeOfflineApiCache(({ url }) => {
      if (url === '/business-types') load();
    });

    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, [fallbackCategories, language]);

  return businessTypes;
}
