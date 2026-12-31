import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

/** 把 Leaflet 当前缩放级别同步给 React，用于城市/区县两层标记切换 */
export default function ZoomListener({ onChange }: { onChange: (zoom: number) => void }) {
  const map = useMap();
  useEffect(() => {
    const emit = () => onChange(map.getZoom());
    emit();
    map.on('zoomend', emit);
    return () => {
      map.off('zoomend', emit);
    };
  }, [map, onChange]);
  return null;
}
