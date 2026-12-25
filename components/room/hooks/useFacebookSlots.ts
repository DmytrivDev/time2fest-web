/** Вікна кімнати 2–4, де зараз Facebook (плеєр чи запит згоди): звуком там керує сам Facebook, нашої кнопки звуку немає. */
import { create } from 'zustand';

interface FacebookSlots {
  slots: readonly number[];
  mark(slot: number, on: boolean): void;
}

export const useFacebookSlots = create<FacebookSlots>((set) => ({
  slots: [],
  mark: (slot, on) =>
    set((s) => (s.slots.includes(slot) === on ? s : { slots: on ? [...s.slots, slot] : s.slots.filter((x) => x !== slot) })),
}));
