import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Button,
  IconButton,
  SegmentedControl,
  Tabs,
  Dialog,
  DialogHeader,
  DialogFooter,
  Menu,
  Slider,
  Switch,
  Checkbox,
  ProgressBar,
  ProgressRing,
  Panel,
  Kbd,
  Badge,
  EmptyState,
} from '../../components/ui';
import { expectTouchTarget } from '../helpers/responsiveTestUtils';
import { isModalActive } from '../../hooks/useKeyboardShortcuts';

describe('Button', () => {
  it('renders a typed button with a 44px touch target and fires clicks', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn).toHaveAttribute('type', 'button');
    expectTouchTarget(btn, 44);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disables and marks busy while loading, showing the loading label', () => {
    render(
      <Button loading loadingLabel="Saving…">
        Save
      </Button>
    );
    const btn = screen.getByRole('button', { name: 'Saving…' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
  });

  it('supports full width on mobile only', () => {
    render(<Button fullWidth="mobile">Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' }).className).toMatch(/w-full sm:w-auto/);
  });
});

describe('Button variants (destructive)', () => {
  it('renders destructive actions on danger tokens with inverse text', () => {
    render(<Button variant="destructive">Delete Project</Button>);
    const btn = screen.getByRole('button', { name: 'Delete Project' });
    expect(btn.className).toContain('bg-theme-danger');
    expect(btn.className).toContain('text-theme-text-inverse');
    expectTouchTarget(btn, 44);
  });

  it('keeps short text buttons at least 44px wide', () => {
    render(<Button size="sm">OK</Button>);
    expect(screen.getByRole('button', { name: 'OK' }).className).toContain('min-w-[44px]');
  });
});

describe('IconButton', () => {
  it('exposes the label as accessible name and reflects pressed state', () => {
    render(<IconButton icon={<span>i</span>} label="Beat visualizer" pressed tooltip={false} />);
    const btn = screen.getByRole('button', { name: 'Beat visualizer' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expectTouchTarget(btn, 44);
    expect(btn.className).toContain('min-w-[44px]');
  });

  it('omits aria-pressed for non-toggle buttons and shows a tooltip on focus', () => {
    render(<IconButton icon={<span>i</span>} label="Restart" tooltip="Restart track" />);
    const btn = screen.getByRole('button', { name: 'Restart' });
    expect(btn).not.toHaveAttribute('aria-pressed');
    act(() => btn.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Restart track');
  });
});

describe('SegmentedControl', () => {
  const Harness: React.FC<{ semantics: 'radio' | 'toggle' }> = ({ semantics }) => {
    const [v, setV] = useState<'a' | 'b' | 'c'>('a');
    return (
      <SegmentedControl
        ariaLabel="Mode"
        semantics={semantics}
        value={v}
        onChange={setV}
        options={[
          { value: 'a', label: 'Alpha', testId: 'opt-a' },
          { value: 'b', label: 'Beta', testId: 'opt-b' },
          { value: 'c', label: 'Gamma', testId: 'opt-c' },
        ]}
      />
    );
  };

  it('implements radiogroup semantics with roving focus and arrow keys', () => {
    render(<Harness semantics="radio" />);
    const group = screen.getByRole('radiogroup', { name: 'Mode' });
    expect(group).toBeInTheDocument();
    const alpha = screen.getByRole('radio', { name: 'Alpha' });
    expect(alpha).toHaveAttribute('aria-checked', 'true');
    expect(alpha).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Beta' }), { key: 'End' });
    expect(screen.getByRole('radio', { name: 'Gamma' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Gamma' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'true');
  });

  it('implements toggle-group semantics with aria-pressed', () => {
    render(<Harness semantics="toggle" />);
    expect(screen.getByRole('group', { name: 'Mode' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('opt-c'));
    expect(screen.getByTestId('opt-c')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('opt-a')).toHaveAttribute('aria-pressed', 'false');
    expectTouchTarget(screen.getByTestId('opt-a'), 44);
  });
});

describe('Tabs', () => {
  it('renders WAI-ARIA tabs with custom ids and keyboard navigation', () => {
    const Harness = () => {
      const [v, setV] = useState<'one' | 'two'>('one');
      return (
        <Tabs
          ariaLabel="Topics"
          value={v}
          onChange={setV}
          getTabId={(id) => `tab-${id}`}
          items={[
            { id: 'one', label: 'One', controls: 'panel-one' },
            { id: 'two', label: 'Two', controls: 'panel-two' },
          ]}
        />
      );
    };
    render(<Harness />);
    const one = screen.getByRole('tab', { name: 'One' });
    expect(one).toHaveAttribute('id', 'tab-one');
    expect(one).toHaveAttribute('aria-controls', 'panel-one');
    expect(one).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(one, { key: 'ArrowRight' });
    const two = screen.getByRole('tab', { name: 'Two' });
    expect(two).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(two);
    fireEvent.keyDown(two, { key: 'Home' });
    expect(screen.getByRole('tab', { name: 'One' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Dialog', () => {
  const Demo: React.FC<{
    open?: boolean;
    onClose?: () => void;
    layer?: 'modal' | 'gate';
    dismissOnBackdrop?: boolean;
    dismissOnEscape?: boolean;
  }> = ({ open = true, onClose = () => {}, ...rest }) => (
    <Dialog
      open={open}
      onClose={onClose}
      titleId="demo-title"
      descriptionId="demo-desc"
      showDragHandle
      {...rest}
    >
      <DialogHeader
        title="Demo Dialog"
        titleId="demo-title"
        description="Demo description"
        descriptionId="demo-desc"
        onClose={onClose}
        closeLabel="Close demo dialog"
      />
      <p>Body</p>
      <DialogFooter>
        <Button>Cancel</Button>
        <Button variant="primary">Confirm</Button>
      </DialogFooter>
    </Dialog>
  );

  it('renders nothing while closed (keeps global shortcuts enabled)', () => {
    render(<Demo open={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isModalActive()).toBe(false);
  });

  it('puts role=dialog + aria-modal on the overlay with the card as first child', () => {
    render(<Demo />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'demo-title');
    expect(dialog).toHaveAttribute('aria-describedby', 'demo-desc');
    expect(dialog.className).toMatch(/items-end sm:items-center p-0 sm:p-4/);
    const card = dialog.firstElementChild as HTMLElement;
    expect(card.className).toMatch(/border-x-0 border-b-0 sm:border-x-2 sm:border-b-2/);
    expect(card.className).toContain('max-h-[90vh]');
    expect(card.className).toContain('overflow-y-auto');
    expect(screen.getByTestId('bottom-sheet-drag-handle').className).toMatch(/sm:hidden/);
    expect(screen.getByRole('heading', { name: 'Demo Dialog' })).toHaveAttribute(
      'id',
      'demo-title'
    );
  });

  it('focuses the close button first and closes on Escape and backdrop click', () => {
    const onClose = vi.fn();
    render(<Demo onClose={onClose} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close demo dialog' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText('Body'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('gate layer ignores Escape and backdrop clicks', () => {
    const onClose = vi.fn();
    render(
      <Demo onClose={onClose} layer="gate" dismissOnBackdrop={false} dismissOnEscape={false} />
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('z-[100]');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not pop the close tooltip for the automatic initial focus', () => {
    render(<Demo />);
    const closeBtn = screen.getByRole('button', { name: 'Close demo dialog' });
    expect(document.activeElement).toBe(closeBtn);
    expect(screen.queryByRole('tooltip')).toBeNull();
    // Keyboard focus still shows it.
    fireEvent.blur(closeBtn);
    fireEvent.focus(closeBtn);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Close demo dialog');
  });

  it('shows a tooltip for the close button and can disable it while busy', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open onClose={onClose} titleId="busy-title">
        <DialogHeader
          title="Busy Dialog"
          titleId="busy-title"
          onClose={onClose}
          closeLabel="Close busy dialog"
        />
      </Dialog>
    );
    const closeBtn = screen.getByRole('button', { name: 'Close busy dialog' });
    fireEvent.focus(closeBtn);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Close busy dialog');
    fireEvent.blur(closeBtn);

    rerender(
      <Dialog open onClose={onClose} titleId="busy-title">
        <DialogHeader
          title="Busy Dialog"
          titleId="busy-title"
          onClose={onClose}
          closeLabel="Close busy dialog"
          closeDisabled
        />
      </Dialog>
    );
    const disabledClose = screen.getByRole('button', { name: 'Close busy dialog' });
    expect(disabledClose).toBeDisabled();
    fireEvent.click(disabledClose);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stacks footer actions reversed on mobile', () => {
    render(<Demo />);
    const footer = screen.getByRole('button', { name: 'Confirm' }).parentElement as HTMLElement;
    expect(footer.className).toMatch(/flex-col-reverse/);
    expect(footer.className).toMatch(/sm:flex-row/);
  });
});

describe('Menu', () => {
  it('opens a role=menu, navigates with arrows, selects and restores focus', async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <Menu
        label="Line actions"
        items={[
          { id: 'edit', label: 'Edit', onSelect: onEdit },
          { id: 'delete', label: 'Delete', onSelect: onDelete, tone: 'danger' },
        ]}
        trigger={(props) => (
          <button type="button" {...props}>
            More
          </button>
        )}
      />
    );
    expect(screen.queryByRole('menu')).toBeNull();
    const trigger = screen.getByRole('button', { name: 'More' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'Line actions' });
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    const parentKeydown = vi.fn();
    window.addEventListener('keydown', parentKeydown);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(parentKeydown).not.toHaveBeenCalled();
    window.removeEventListener('keydown', parentKeydown);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the sideways arrows from whatever is behind the menu', () => {
    render(
      <Menu
        label="Line actions"
        items={[{ id: 'edit', label: 'Edit', onSelect: vi.fn() }]}
        trigger={(props) => (
          <button type="button" {...props}>
            More
          </button>
        )}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu', { name: 'Line actions' });
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    try {
      // fireEvent answers false when the key was used up
      expect(fireEvent.keyDown(menu, { key: 'ArrowLeft' })).toBe(false);
      expect(fireEvent.keyDown(menu, { key: 'ArrowRight' })).toBe(false);
      expect(behind).not.toHaveBeenCalled();
      expect(screen.getByRole('menu')).toBeInTheDocument();
    } finally {
      window.removeEventListener('keydown', behind);
    }
  });

  it('closes on Escape without selecting', () => {
    const onEdit = vi.fn();
    render(
      <Menu
        label="Actions"
        items={[{ id: 'edit', label: 'Edit', onSelect: onEdit }]}
        trigger={(props) => (
          <button type="button" {...props}>
            Open
          </button>
        )}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onEdit).not.toHaveBeenCalled();
  });

  const openButton = (props: React.ComponentProps<'button'>) => (
    <button type="button" {...props}>
      Open
    </button>
  );

  it('renders radio items with a caption and checked state', () => {
    const onPick = vi.fn();
    render(
      <Menu
        label="Part"
        title="Assign singer"
        items={[
          { id: 'a', label: 'Lead', checked: true, onSelect: () => onPick('a') },
          { id: 'b', label: 'Partner', checked: false, onSelect: () => onPick('b') },
        ]}
        trigger={openButton}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('Assign singer')).toHaveAttribute('role', 'presentation');
    const radios = screen.getAllByRole('menuitemradio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
    fireEvent.click(radios[1]);
    expect(onPick).toHaveBeenCalledWith('b');
  });

  it('portals into document.body with fixed positioning and closes when scrolled out of sight', () => {
    const { container } = render(
      <div style={{ overflow: 'auto' }}>
        <Menu
          label="Row"
          portal
          items={[{ id: 'x', label: 'Item', onSelect: vi.fn() }]}
          trigger={openButton}
        />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const menu = screen.getByRole('menu', { name: 'Row' });
    expect(container.contains(menu)).toBe(false);
    expect(document.body.contains(menu)).toBe(true);
    expect(menu.style.position).toBe('fixed');

    // Clicking inside the portaled menu does not count as an outside click
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'Item' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    // A scroll that leaves the trigger in place keeps the menu; one that takes it out of
    // sight closes it
    fireEvent.scroll(window);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    screen.getByRole('button', { name: 'Open' }).getBoundingClientRect = () =>
      new DOMRect(0, -80, 40, 40);
    fireEvent.scroll(window);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('returns focus to the trigger on Tab when portaled', () => {
    render(
      <Menu
        label="Row"
        portal
        items={[{ id: 'x', label: 'Item', onSelect: vi.fn() }]}
        trigger={openButton}
      />
    );
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('opens upward when there is no room below the trigger (side="auto")', () => {
    render(
      <Menu
        label="Row"
        side="auto"
        items={[
          { id: 'x', label: 'One', onSelect: vi.fn() },
          { id: 'y', label: 'Two', onSelect: vi.fn() },
        ]}
        trigger={openButton}
      />
    );
    const trigger = screen.getByRole('button', { name: 'Open' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight - 40,
      bottom: window.innerHeight - 8,
      left: 10,
      right: 60,
      width: 50,
      height: 32,
      x: 10,
      y: window.innerHeight - 40,
      toJSON: () => ({}),
    });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu').className).toContain('bottom-full');
  });
});

describe('Slider', () => {
  it('reports changes, commits on interaction end, and exposes value text', () => {
    const onChange = vi.fn();
    const onChangeEnd = vi.fn();
    const Harness = () => {
      const [v, setV] = useState(0.2);
      return (
        <Slider
          label="Guide vocal level"
          value={v}
          min={0}
          max={0.5}
          step={0.05}
          onChange={(next) => {
            onChange(next);
            setV(next);
          }}
          onChangeEnd={onChangeEnd}
          valueText={(val) => `${Math.round(val * 100)}%`}
        />
      );
    };
    render(<Harness />);
    const slider = screen.getByRole('slider', { name: 'Guide vocal level' });
    expect(slider).toHaveAttribute('aria-valuetext', '20%');
    expect((slider as HTMLInputElement).style.getPropertyValue('--ks-range-fill')).toBe('40.00%');
    fireEvent.change(slider, { target: { value: '0.35' } });
    expect(onChange).toHaveBeenCalledWith(0.35);
    fireEvent.pointerUp(slider);
    expect(onChangeEnd).toHaveBeenCalledWith(0.35);
    expectTouchTarget(slider, 44);
  });
});

describe('Switch & Checkbox', () => {
  it('Switch toggles aria-checked', async () => {
    const user = userEvent.setup();
    const Harness = () => {
      const [on, setOn] = useState(false);
      return <Switch checked={on} onChange={setOn} label="Countdown cues" />;
    };
    render(<Harness />);
    const sw = screen.getByRole('switch', { name: 'Countdown cues' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('Switch takes a tap over 44 px, though the track it draws is 24 px tall', () => {
    render(<Switch checked={false} onChange={() => {}} label="Countdown cues" />);
    const sw = screen.getByRole('switch', { name: 'Countdown cues' });
    // The button is the tap area, 44 px both ways; with a mouse it is the track's own height
    const classes = sw.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['h-11', 'min-w-[44px]', 'mouse:h-6']));
    expect(sw.firstElementChild?.className.split(/\s+/)).toContain('h-6');
  });

  it('Checkbox is a native labelled checkbox', () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="Include chords" />);
    const cb = screen.getByRole('checkbox', { name: 'Include chords' });
    fireEvent.click(cb);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Progress', () => {
  it('ProgressBar and ProgressRing expose progressbar semantics', () => {
    render(
      <>
        <ProgressBar value={42} label="Upload progress" />
        <ProgressRing value={73} label="Processing progress" />
      </>
    );
    expect(screen.getByRole('progressbar', { name: 'Upload progress' })).toHaveAttribute(
      'aria-valuenow',
      '42'
    );
    expect(screen.getByRole('progressbar', { name: 'Processing progress' })).toHaveAttribute(
      'aria-valuenow',
      '73'
    );
  });
});

describe('Panel', () => {
  it('labels the region by its title and persists collapsed state', () => {
    const { unmount } = render(
      <Panel title="Audio Mix" collapsible storageKey="test-mix">
        <p>Mix body</p>
      </Panel>
    );
    expect(screen.getByRole('region', { name: 'Audio Mix' })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /audio mix/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Mix body')).not.toBeVisible();
    unmount();
    render(
      <Panel title="Audio Mix" collapsible storageKey="test-mix">
        <p>Mix body</p>
      </Panel>
    );
    expect(screen.getByRole('button', { name: /audio mix/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });
});

describe('Kbd, Badge, EmptyState', () => {
  it('renders keyboard keys and maps Mod to a platform label', () => {
    const { container } = render(<Kbd keys={['Mod', 'K']} />);
    const kbds = container.querySelectorAll('kbd');
    expect(kbds).toHaveLength(2);
    expect(['⌘', 'Ctrl']).toContain(kbds[0].textContent);
    expect(kbds[1].textContent).toBe('K');
  });

  it('renders badges and empty states', () => {
    render(
      <>
        <Badge tone="success" dot>
          Ready
        </Badge>
        <EmptyState title="No songs yet" description="Add your first track" />
      </>
    );
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('No songs yet')).toBeInTheDocument();
  });
});
