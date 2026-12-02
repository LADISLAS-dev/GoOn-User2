function createDiscoveryLocationService({ fetchImpl = global.fetch, now = () => Date.now() } = {}) {
  let nextRequestAt = 0;

  return {
    async search(address) {
      if (typeof address !== 'string' || address.trim().length < 3 || address.trim().length > 240) {
        throw Object.assign(new Error('Adresse invalide.'), { status: 400 });
      }
      const currentTime = now();
      if (currentTime < nextRequestAt) {
        throw Object.assign(new Error('Veuillez patienter avant de relancer la recherche.'), { status: 429 });
      }
      nextRequestAt = currentTime + 1100;
      if (/\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/i.test(address)) {
        try {
          const censusUrl = new URL('https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress');
          censusUrl.search = new URLSearchParams({ address: address.trim(), benchmark: 'Public_AR_Current', vintage: 'Current_Current', format: 'json' });
          const censusResponse = await fetchImpl(censusUrl, { signal: AbortSignal.timeout(10000) });
          if (censusResponse.ok) {
            const census = await censusResponse.json();
            const matches = census.result?.addressMatches || [];
            const unique = new Map();
            for (const match of matches.slice(0, 5)) {
              const latitude = match.coordinates?.y;
              const longitude = match.coordinates?.x;
              if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
                || !Number.isFinite(longitude) || Math.abs(longitude) > 180) continue;
              unique.set(`${latitude}:${longitude}`, {
                latitude,
                longitude,
                label: String(match.matchedAddress || '').slice(0, 500),
                city: String(match.addressComponents?.city || '').slice(0, 120),
                state: String(match.geographies?.States?.[0]?.NAME || match.addressComponents?.state || '').slice(0, 120),
                country: 'United States',
                source: 'manual',
              });
            }
            if (unique.size) return [...unique.values()];
          }
        } catch (_) {}
      }
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.search = new URLSearchParams({ q: address.trim(), format: 'jsonv2', addressdetails: '1', limit: '5' });
      let response;
      try {
        response = await fetchImpl(url, {
          headers: { 'User-Agent': 'GoOn/1.0 (business discovery location)', Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
      } catch (_) {
        throw Object.assign(new Error('Recherche de localisation indisponible.'), { status: 503 });
      }
      if (!response.ok) throw Object.assign(new Error('Recherche de localisation indisponible.'), { status: 503 });
      const rows = await response.json();
      if (!Array.isArray(rows)) throw Object.assign(new Error('Recherche de localisation indisponible.'), { status: 503 });
      return rows.slice(0, 5).map((row) => {
        const latitude = Number(row.lat);
        const longitude = Number(row.lon);
        if (row.lat == null || row.lon == null || !Number.isFinite(latitude) || Math.abs(latitude) > 90
          || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
        const area = row.address || {};
        return {
          latitude,
          longitude,
          label: String(row.display_name || '').slice(0, 500),
          city: String(area.city || area.town || area.village || area.municipality || '').slice(0, 120),
          state: String(area.state || '').slice(0, 120),
          country: String(area.country || '').slice(0, 120),
          source: 'manual',
        };
      }).filter(Boolean);
    },
  };
}

module.exports = { createDiscoveryLocationService };