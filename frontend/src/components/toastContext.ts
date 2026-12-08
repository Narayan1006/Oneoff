import { createContext, useContext } from 'react';

export interface ToastItem {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

export interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, 'id'>) => void;
}

export const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
