import React, {Children, Fragment, isValidElement, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from './icons.jsx';
import {useControlPopover} from './useControlPopover.js';
import './select.css';

const textOf = children => Children.toArray(children).map(child => isValidElement(child) ? textOf(child.props.children) : String(child ?? '')).join('');
function collectOptions(children, group = null, groupDisabled = false, output = []) {
  Children.forEach(children, child => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) collectOptions(child.props.children, group, groupDisabled, output);
    else if (child.type === 'optgroup') collectOptions(child.props.children, child.props.label, groupDisabled || child.props.disabled, output);
    else if (child.type === 'option' && !child.props.hidden) output.push({value: String(child.props.value ?? textOf(child.props.children)), label: child.props.children, text: textOf(child.props.children), disabled: Boolean(groupDisabled || child.props.disabled), group});
  });
  return output;
}

export function Select({children, value, defaultValue, onChange, className = '', id: suppliedId, name, form, disabled = false, required = false, menuMinWidth = 180, onKeyDown, onClick, ...props}) {
  const generatedId = useId();
  const id = suppliedId || `select-${generatedId}`;
  const options = useMemo(() => collectOptions(children), [children]);
  const [internalValue, setInternalValue] = useState(defaultValue ?? options[0]?.value ?? '');
  const currentValue = String(value ?? internalValue);
  const selectedIndex = options.findIndex(option => option.value === currentValue);
  const selected = options[selectedIndex];
  const [active, setActive] = useState(0);
  const typeahead = useRef({text: '', at: 0});
  const {open, setOpen, triggerRef, popoverRef, popoverStyle, close} = useControlPopover({disabled, minWidth: menuMinWidth, maxHeight: 320});
  const listId = `${id}-listbox`;
  const activeId = `${id}-option-${active}`;

  useLayoutEffect(() => {
    if (open) setActive(selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : Math.max(0, options.findIndex(option => !option.disabled)));
  }, [open, selectedIndex]);
  useLayoutEffect(() => {
    if (!open) return;
    const menu = popoverRef.current, option = document.getElementById(activeId);
    if (!menu || !option) return;
    const container = menu.getBoundingClientRect(), target = option.getBoundingClientRect();
    if (target.top < container.top + 8) menu.scrollTop -= container.top + 8 - target.top;
    else if (target.bottom > container.bottom - 8) menu.scrollTop += target.bottom - container.bottom + 8;
  }, [open, active, activeId, popoverRef]);

  function choose(index) {
    const option = options[index];
    if (!option || option.disabled || disabled) return;
    if (value === undefined) setInternalValue(option.value);
    if (option.value !== currentValue) {
      const target = {name, value: option.value};
      onChange?.({target, currentTarget: target, type: 'change'});
    }
    close(); triggerRef.current?.focus({preventScroll: true});
  }
  function move(direction, from = active) {
    for (let step = 1; step <= options.length; step++) {
      const index = (from + direction * step + options.length) % options.length;
      if (!options[index].disabled) { setActive(index); return; }
    }
  }
  function keyDown(event) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab') { close(); return; }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (!open) setOpen(true); else move(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if ((event.key === 'Home' || event.key === 'End') && open) {
      event.preventDefault();
      const index = event.key === 'Home' ? options.findIndex(option => !option.disabled) : options.findLastIndex(option => !option.disabled);
      if (index >= 0) setActive(index);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(active); else setOpen(true);
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      const character = event.key.toLocaleLowerCase();
      const previous = now - typeahead.current.at < 700 ? typeahead.current.text : '';
      const query = previous === character ? character : previous + character;
      typeahead.current = {text: query, at: now};
      const start = open ? active : selectedIndex;
      for (let step = 1; step <= options.length; step++) {
        const index = (Math.max(start, -1) + step) % options.length;
        if (!options[index].disabled && options[index].text.toLocaleLowerCase().startsWith(query)) {
          if (open) setActive(index); else choose(index);
          break;
        }
      }
    }
  }

  const full = className.split(/\s+/).includes('select');
  return <span className={`aureon-select${full ? ' is-full' : ''}${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}>
    <button {...props} type="button" id={id} form={form} ref={triggerRef} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open && options[active] ? activeId : undefined} aria-required={required || undefined} disabled={disabled} className={`aureon-select-trigger ${className}`} onKeyDown={keyDown} onClick={event => { onClick?.(event); if (!event.defaultPrevented) setOpen(previous => !previous); }}>
      <span className={`aureon-select-value${currentValue === '' ? ' is-placeholder' : ''}`}>{selected?.label ?? '—'}</span><Icon className="aureon-select-chevron" name="chevron-down" size={16}/>
    </button>
    {name ? <input type="hidden" name={name} form={form} value={currentValue} disabled={disabled}/> : null}
    {open && createPortal(<div ref={popoverRef} id={listId} className="aureon-select-menu" role="listbox" aria-label={props['aria-label']} aria-labelledby={props['aria-labelledby'] || (!props['aria-label'] ? id : undefined)} style={popoverStyle} onMouseDown={event => event.preventDefault()}>
      {options.map((option, index) => <Fragment key={`${option.value}-${index}`}>
        {option.group && option.group !== options[index - 1]?.group ? <div className="aureon-select-group" role="presentation">{option.group}</div> : null}
        <div id={`${id}-option-${index}`} role="option" aria-selected={option.value === currentValue} aria-disabled={option.disabled || undefined} className={`aureon-select-option${index === active ? ' is-active' : ''}${option.value === currentValue ? ' is-selected' : ''}`} onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>
          <span>{option.label}</span>{option.value === currentValue ? <Icon name="check" size={16}/> : <span className="aureon-select-check-space"/>}
        </div>
      </Fragment>)}
    </div>, document.body)}
  </span>;
}
