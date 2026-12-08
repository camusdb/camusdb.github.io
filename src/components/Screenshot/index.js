import React from 'react';
import ThemedImage from '@theme/ThemedImage';
import {useBaseUrlUtils} from '@docusaurus/useBaseUrl';

// One capture from `npm run screenshots`, in the theme of the page: `dashboard-kill` is
// static/img/screenshots/dashboard-kill-light.webp and -dark.webp. The width and height of the
// file reserve the space, because the image loads only when the reader gets near it.
export default function Screenshot({name, alt, width, height}) {
  const {withBaseUrl} = useBaseUrlUtils();

  return (
    <p>
      <ThemedImage
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        style={{height: 'auto'}}
        sources={{
          light: withBaseUrl(`/img/screenshots/${name}-light.webp`),
          dark: withBaseUrl(`/img/screenshots/${name}-dark.webp`),
        }}
      />
    </p>
  );
}
