import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { ApiError } from './lib/api';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/Toast';
import { DialogHost } from './components/Dialog';
import { router } from './router';
import './lib/khmerFont';
import './lib/datePicker';
// Inter: the English UI font (screen-tuned, tabular figures for tables); Khmer stays GS Khmer.
import '@fontsource-variable/inter';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/prototype.css';
import './styles/app.css';
import './styles/buttons.css';
import './styles/density.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Don't retry errors the user can't fix by waiting.
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
          <DialogHost />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
