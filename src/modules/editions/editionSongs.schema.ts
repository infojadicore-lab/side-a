import { z } from 'zod';

const blankToNull = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

const optionalUrl = z.preprocess(blankToNull, z.string().url('Enter a valid link').nullable()).optional();

export const createEditionSongSchema = z.object({
  title: z.string().trim().min(1, 'Enter a song or album').max(200),
  artist: z.string().trim().min(1, 'Enter the artist').max(200),
  note: z.preprocess(blankToNull, z.string().max(500).nullable()).optional(),
  link: optionalUrl,
});

export const updateEditionSongSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  artist: z.string().trim().min(1).max(200).optional(),
  note: z.preprocess(blankToNull, z.string().max(500).nullable()).optional(),
  link: optionalUrl,
  status: z.enum(['published', 'hidden']).optional(),
});

export const editionSongVoteSchema = z.object({
  direction: z.enum(['up', 'down']),
});
