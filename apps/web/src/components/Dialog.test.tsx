import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { alertDialog, confirmDialog, DialogHost, promptDialog } from './Dialog';

describe('Dialog', () => {
  it('asks to delete with a red "Delete" button and resolves true on it', async () => {
    render(<DialogHost />);
    let answer: Promise<boolean>;
    act(() => {
      answer = confirmDialog('Delete “image.png”?');
    });
    expect(await screen.findByRole('alertdialog')).toHaveAttribute('data-tone', 'danger');
    expect(screen.getByText('Are you sure?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await expect(answer!).resolves.toBe(true);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('resolves false on Cancel and on Escape', async () => {
    render(<DialogHost />);
    let a: Promise<boolean>;
    act(() => {
      a = confirmDialog('Discard your changes?');
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(a!).resolves.toBe(false);
    let b: Promise<boolean>;
    act(() => {
      b = confirmDialog('Leave the group?');
    });
    await screen.findByRole('alertdialog');
    await userEvent.keyboard('{Escape}');
    await expect(b!).resolves.toBe(false);
  });

  it('returns the typed text from a prompt, or null when cancelled', async () => {
    render(<DialogHost />);
    let a: Promise<string | null>;
    act(() => {
      a = promptDialog('Why is this being cancelled?');
    });
    await userEvent.type(await screen.findByRole('textbox'), 'Wrong client{Enter}');
    await expect(a!).resolves.toBe('Wrong client');
    let b: Promise<string | null>;
    act(() => {
      b = promptDialog('New unit');
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(b!).resolves.toBeNull();
  });

  it('shows an alert with one OK button', async () => {
    render(<DialogHost />);
    let a: Promise<void>;
    act(() => {
      a = alertDialog({ tone: 'success', title: 'Saved', message: 'All done.' });
    });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    await expect(a!).resolves.toBeUndefined();
  });
});
