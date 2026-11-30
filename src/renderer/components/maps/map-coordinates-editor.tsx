/**
 * Coordenadas editables de un punto (#155, §8.3).
 *
 * Grados decimales con 7 decimales y separador del idioma. `Intro` o salir del
 * campo aplica las dos coordenadas en un paso; `Esc` revierte. Las líneas y
 * polígonos se editan arrastrando vértices y no ofrecen campos.
 */
import { useState } from 'react';

import type { MapPosition } from '../../../shared/maps/document';
import type { Formatters } from '../../i18n/formats';
import { useI18n } from '../../i18n/provider';
import { TextField } from '../text-field';

export const MAP_COORDINATE_DECIMALS = 7;
export const MAP_LONGITUDE_MIN = -180;
export const MAP_LONGITUDE_MAX = 180;
export const MAP_LATITUDE_MIN = -90;
export const MAP_LATITUDE_MAX = 90;

export interface MapCoordinatesEditorProps {
  readonly longitude: number;
  readonly latitude: number;
  readonly readOnly: boolean;
  readonly onApply: (position: MapPosition) => void;
}

type CoordinateKind = 'longitude' | 'latitude';

interface CoordinateError {
  readonly longitude: string | null;
  readonly latitude: string | null;
}

function parseCoordinate(raw: string): number | null {
  const normalized = raw.trim().replace(/\s+/gu, '').replace(',', '.');

  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(normalized)) {
    return null;
  }

  const value = Number(normalized);

  return Number.isFinite(value) ? value : null;
}

function formatCoordinate(formats: Formatters, value: number): string {
  return formats.formatNumber(value, {
    minimumFractionDigits: MAP_COORDINATE_DECIMALS,
    maximumFractionDigits: MAP_COORDINATE_DECIMALS,
    useGrouping: false,
  });
}

export function MapCoordinatesEditor({
  longitude,
  latitude,
  readOnly,
  onApply,
}: MapCoordinatesEditorProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.editor.coordinates;
  const [longitudeDraft, setLongitudeDraft] = useState<string | null>(null);
  const [latitudeDraft, setLatitudeDraft] = useState<string | null>(null);
  const [errors, setErrors] = useState<CoordinateError>({
    longitude: null,
    latitude: null,
  });
  const longitudeText = longitudeDraft ?? formatCoordinate(formats, longitude);
  const latitudeText = latitudeDraft ?? formatCoordinate(formats, latitude);

  const revert = (): void => {
    setLongitudeDraft(null);
    setLatitudeDraft(null);
    setErrors({ longitude: null, latitude: null });
  };

  const validate = (
    kind: CoordinateKind,
    raw: string,
  ): { readonly value: number | null; readonly error: string | null } => {
    const value = parseCoordinate(raw);

    if (value === null) {
      return { value: null, error: copy.invalidNumber };
    }

    if (kind === 'longitude') {
      return value < MAP_LONGITUDE_MIN || value > MAP_LONGITUDE_MAX
        ? { value: null, error: copy.invalidLongitude }
        : { value, error: null };
    }

    return value < MAP_LATITUDE_MIN || value > MAP_LATITUDE_MAX
      ? { value: null, error: copy.invalidLatitude }
      : { value, error: null };
  };

  const commit = (): void => {
    if (readOnly) {
      return;
    }

    const nextLongitude = validate('longitude', longitudeText);
    const nextLatitude = validate('latitude', latitudeText);

    if (nextLongitude.error !== null || nextLatitude.error !== null) {
      setErrors({
        longitude: nextLongitude.error,
        latitude: nextLatitude.error,
      });
      return;
    }

    setErrors({ longitude: null, latitude: null });

    const lng = nextLongitude.value;
    const lat = nextLatitude.value;

    if (lng === null || lat === null) {
      return;
    }

    if (lng === longitude && lat === latitude) {
      return;
    }

    onApply([lng, lat]);
    setLongitudeDraft(null);
    setLatitudeDraft(null);
  };

  return (
    <fieldset className="wc-map-editor__coordinates">
      <legend>{copy.title}</legend>
      <p className="wc-map-editor__hint">{copy.hint}</p>

      {readOnly ? (
        <p className="wc-map-editor__coordinates-readonly">{copy.readOnly}</p>
      ) : null}

      <TextField
        label={copy.longitude}
        value={longitudeText}
        readOnly={readOnly}
        spellCheck={false}
        error={errors.longitude ?? undefined}
        onChange={(event) => {
          setLongitudeDraft(event.target.value);
          setErrors((current) => ({ ...current, longitude: null }));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
            return;
          }

          if (event.key === 'Escape') {
            event.preventDefault();
            revert();
          }
        }}
      />

      <TextField
        label={copy.latitude}
        value={latitudeText}
        readOnly={readOnly}
        spellCheck={false}
        error={errors.latitude ?? undefined}
        onChange={(event) => {
          setLatitudeDraft(event.target.value);
          setErrors((current) => ({ ...current, latitude: null }));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
            return;
          }

          if (event.key === 'Escape') {
            event.preventDefault();
            revert();
          }
        }}
      />
    </fieldset>
  );
}
