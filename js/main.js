/* ContactHub: storage, contact rendering, form validation and user interactions. */
(function initializeContactHub() {
  'use strict';

  // Keep application state private so it does not create global variables.
  function getElementById(elementId) {
    return document.getElementById(elementId);
  }
  const CONTACTS_STORAGE_KEY = 'contacts';
  const contactModalElement = getElementById('contactModal');
  const contactFormElement = getElementById('contactForm');
  let contacts = [];
  let editingContactId = null;
  let avatarDataUrl = '';
  let avatarUploadVersion = 0;
  let isAvatarUploading = false;
  let elementToRestoreFocus = null;
  const reducedMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionEasing = 'cubic-bezier(.22, 1, .36, 1)';
  const activeAnimations = new Set();
  function handleMotionPreferenceChange(event) {
    if (event.matches) activeAnimations.forEach(animation => animation.cancel());
  }

  // Track only this application's animations and respect reduced-motion settings.
  function animateElement(element, keyframes, animationOptions = {}) {
    if (!element || reducedMotionPreference.matches || !element.animate) return;
    const animation = element.animate(keyframes, { duration: 420, easing: motionEasing, ...animationOptions });
    activeAnimations.add(animation);
    animation.finished.then(() => activeAnimations.delete(animation), () => activeAnimations.delete(animation));
    return animation;
  }
  function animateElementEntrance(element, delayMilliseconds = 0) {
    animateElement(element, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }], { delay: delayMilliseconds, fill: 'backwards' });
  }
  function updateStatisticCounter(elementId, contactCount) {
    const counterElement = getElementById(elementId);
    if (counterElement.textContent === String(contactCount)) return;
    counterElement.textContent = contactCount;
    animateElement(counterElement, [{ opacity: .4, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 300 });
  }

  // Escape user-entered text before inserting it into an HTML template.
  function escapeHtml(value) {
    const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, character => htmlEntities[character]);
  }

  function createIconMarkup(iconName, useRegularStyle = false) {
    return `<i class="fa-${useRegularStyle ? 'regular' : 'solid'} fa-${iconName}" aria-hidden="true"></i>`;
  }

  function getNameInitials(fullName) {
    const nameParts = fullName.trim().split(/\s+/);
    const firstInitial = nameParts[0][0];
    const lastInitial = nameParts.length > 1 ? nameParts.at(-1)[0] : '';
    return (firstInitial + lastInitial).toUpperCase();
  }

  // Stored avatars must be embedded raster images, rather than arbitrary URLs.
  function getSafeAvatarDataUrl(avatarValue) {
    const embeddedImagePattern = /^data:image\/(jpeg|png|webp|gif);base64,[a-zA-Z0-9+/=]+$/;
    return typeof avatarValue === 'string' && embeddedImagePattern.test(avatarValue) ? avatarValue : '';
  }

  // Normalize Egyptian country prefixes so +20 and local numbers compare equally.
  function normalizePhoneNumber(phoneNumber) {
    return phoneNumber.replace(/[\s()+-]/g, '').replace(/^(?:0020|20)0?/, '0');
  }
  const contactAvatarColorPairs = [['blue-500', 'blue-600'], ['violet-500', 'purple-600'], ['emerald-500', 'teal-600'], ['rose-500', 'pink-600'], ['amber-500', 'orange-600'], ['cyan-500', 'blue-600'], ['indigo-500', 'violet-600'], ['fuchsia-500', 'pink-600']];

  // Read saved contacts and discard malformed or repeated records before rendering.
  function loadContactsFromStorage() {
    try {
      const savedContacts = JSON.parse(localStorage.getItem(CONTACTS_STORAGE_KEY) || '[]');
      if (!Array.isArray(savedContacts)) throw new Error('Invalid contact list');
      const loadedContactIds = new Set();
      contacts = savedContacts.filter(contact => {
        if (!contact || typeof contact.id !== 'string' || loadedContactIds.has(contact.id)) return false;
        loadedContactIds.add(contact.id);
        return typeof contact.name === 'string' && contact.name.trim() && typeof contact.phone === 'string';
      }).map(contact => ({
        id: contact.id, name: contact.name, phone: contact.phone,
        email: typeof contact.email === 'string' ? contact.email : '',
        address: typeof contact.address === 'string' ? contact.address : '',
        notes: typeof contact.notes === 'string' ? contact.notes : '',
        group: ['family', 'friends', 'work', 'school', 'other'].includes(contact.group) ? contact.group : '',
        avatar: getSafeAvatarDataUrl(contact.avatar), isFavorite: contact.isFavorite === true,
        isEmergency: contact.isEmergency === true, createdAt: contact.createdAt
      }));
    } catch {
      contacts = [];
      showContactAlert('error', 'Could not load contacts', 'Saved contacts could not be read. Please check that browser storage is available.');
    }
  }

  // Commit storage before updating the UI, so a failed write never reports success.
  function saveContactsAndRefresh(updatedContacts) {
    try { localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(updatedContacts)); }
    catch {
      const message = 'Your changes could not be saved. Browser storage may be full or disabled. Try a smaller photo or enable storage.';
      if (contactModalElement.open) { getElementById('formError').textContent = message; getElementById('formError').hidden = false; getElementById('formError').scrollIntoView({ block: 'nearest' }); }
      else showContactAlert('error', 'Could not save changes', message);
      return false;
    }
    contacts = updatedContacts;
    renderContactDashboard();
    return true;
  }

  // Reuse consistent SweetAlert styling; success messages can dismiss automatically.
  function showContactAlert(alertType, title, message, autoDismiss = false) {
    return Swal.fire({ icon: alertType, title, text: message, ...(autoDismiss ? { timer: 1500, showConfirmButton: false } : {}), confirmButtonColor: '#7c3aed', heightAuto: false });
  }

  // Show the saved photo, or generate initials with a consistent color pair.
  function createContactAvatarMarkup(contact, useSmallAvatar = false) {
    const [gradientStartColor, gradientEndColor] = contactAvatarColorPairs[contact.name.length % contactAvatarColorPairs.length];
    const avatarContent = contact.avatar ? `<img src="${escapeHtml(contact.avatar)}" alt="" loading="lazy">` : escapeHtml(getNameInitials(contact.name));
    return `<div class="avatar${useSmallAvatar ? ' avatar-small' : ''}" style="--avatar-gradient:linear-gradient(to bottom right in oklab,var(--color-${gradientStartColor}),var(--color-${gradientEndColor}))" aria-hidden="true">${avatarContent}</div>`;
  }

  // Build one contact card, including its details, native links and action buttons.
  function createContactCardMarkup(contact) {
    const escapedContactId = escapeHtml(contact.id);
    const escapedContactName = escapeHtml(contact.name);
    function createActionButtonMarkup(actionName, iconMarkup, buttonLabel, isPressed) {
      return `<button type="button" class="action action-${actionName}" data-action="${actionName}" title="${buttonLabel}" aria-label="${buttonLabel} ${escapedContactName}" ${isPressed === undefined ? '' : `aria-pressed="${isPressed}"`}>${iconMarkup}</button>`;
    }
    return `<article class="contact-card" data-id="${escapedContactId}" aria-label="${escapedContactName}">
      <div class="contact-body"><div class="contact-top"><div class="avatar-wrap">${createContactAvatarMarkup(contact)}${contact.isFavorite ? `<span class="avatar-badge badge-favorite">${createIconMarkup('star')}</span>` : ''}${contact.isEmergency ? `<span class="avatar-badge badge-emergency">${createIconMarkup('heart-pulse')}</span>` : ''}</div>
        <div class="contact-identity"><h3 class="truncate" title="${escapedContactName}">${escapedContactName}</h3><div class="contact-phone"><span class="phone-tile">${createIconMarkup('phone')}</span><span class="truncate">${escapeHtml(contact.phone)}</span></div></div></div>
        <div class="contact-details">${contact.email ? `<div class="detail-row"><span class="detail-icon detail-email">${createIconMarkup('envelope')}</span><span class="truncate" title="${escapeHtml(contact.email)}">${escapeHtml(contact.email)}</span></div>` : ''}${contact.address ? `<div class="detail-row"><span class="detail-icon detail-address">${createIconMarkup('location-dot')}</span><span class="truncate" title="${escapeHtml(contact.address)}">${escapeHtml(contact.address)}</span></div>` : ''}</div>
        ${contact.group || contact.isEmergency ? `<div class="contact-tags">${contact.group ? `<span class="tag tag-${escapeHtml(contact.group)}">${escapeHtml(contact.group)}</span>` : ''}${contact.isEmergency ? `<span class="tag tag-emergency">${createIconMarkup('heart-pulse')}Emergency</span>` : ''}</div>` : ''}
      </div>
      <div class="contact-footer"><div class="action-group"><a class="action action-call" href="tel:${escapeHtml(contact.phone.replace(/[\s()-]/g, ''))}" title="Call" aria-label="Call ${escapedContactName}">${createIconMarkup('phone')}</a>${contact.email ? `<a class="action action-email" href="mailto:${escapeHtml(contact.email)}" title="Email" aria-label="Email ${escapedContactName}">${createIconMarkup('envelope')}</a>` : ''}</div><div class="action-group">
        ${createActionButtonMarkup('favorite', createIconMarkup('star', !contact.isFavorite), 'Favorite', contact.isFavorite)}${createActionButtonMarkup('emergency', createIconMarkup(contact.isEmergency ? 'heart-pulse' : 'heart', !contact.isEmergency), 'Emergency', contact.isEmergency)}${createActionButtonMarkup('edit', createIconMarkup('pen'), 'Edit')}${createActionButtonMarkup('delete', createIconMarkup('trash'), 'Delete')}
      </div></div></article>`;
  }

  // Refresh a Favorites/Emergency list and animate only newly added entries.
  function renderQuickContactList(elementId, contactsForList, emptyMessage) {
    const listContainerElement = getElementById(elementId);
    const previousContactIds = new Set([...listContainerElement.children].map(element => element.dataset.id));
    listContainerElement.innerHTML = contactsForList.length ? contactsForList.map(contact => `<a class="quick-contact" data-id="${escapeHtml(contact.id)}" href="tel:${escapeHtml(contact.phone.replace(/[\s()-]/g, ''))}" aria-label="Call ${escapeHtml(contact.name)}"><div class="quick-avatar">${createContactAvatarMarkup(contact, true)}</div><div class="quick-name"><h3 class="truncate">${escapeHtml(contact.name)}</h3><p class="truncate">${escapeHtml(contact.phone)}</p></div><span class="quick-call">${createIconMarkup('phone')}</span></a>`).join('') : `<p class="quick-empty">${emptyMessage}</p>`;
    [...listContainerElement.children].filter(element => element.dataset.id && !previousContactIds.has(element.dataset.id)).slice(0, 8).forEach((element, index) => animateElementEntrance(element, index * 30));
  }

  // Match the active search against the name, email and normalized phone number.
  function renderContactCards() {
    const contactsGridElement = getElementById('contacts-grid');
    const previousContactIds = new Set([...contactsGridElement.children].map(element => element.dataset.id));
    const searchQuery = getElementById('searchInput').value.trim().toLocaleLowerCase();
    const normalizedPhoneQuery = normalizePhoneNumber(searchQuery);
    const matchingContacts = contacts.filter(contact => contact.name.toLocaleLowerCase().includes(searchQuery) || contact.email.toLocaleLowerCase().includes(searchQuery) || contact.phone.toLowerCase().includes(searchQuery) || (normalizedPhoneQuery && normalizePhoneNumber(contact.phone).includes(normalizedPhoneQuery)));
    getElementById('contacts-grid').innerHTML = matchingContacts.length ? matchingContacts.map(createContactCardMarkup).join('') : `<div class="empty-state"><div class="empty-icon">${createIconMarkup('address-book')}</div><p>No contacts found</p><p>${searchQuery ? 'Try a different name, phone number, or email' : 'Click "Add Contact" to get started'}</p></div>`;
    getElementById('status-message').textContent = `${matchingContacts.length} contact${matchingContacts.length === 1 ? '' : 's'} found`;
    // Only new results enter; existing cards stay still when a flag changes.
    [...contactsGridElement.children].filter(element => element.dataset.id && !previousContactIds.has(element.dataset.id)).slice(0, 12).forEach((element, index) => animateElementEntrance(element, Math.min(index * 35, 175)));
    if (!matchingContacts.length) animateElementEntrance(contactsGridElement.querySelector('.empty-state'));
  }

  // Keep the grid, statistics and quick-access lists in sync after a saved change.
  function renderContactDashboard() {
    const favoriteContacts = contacts.filter(contact => contact.isFavorite);
    const emergencyContacts = contacts.filter(contact => contact.isEmergency);
    updateStatisticCounter('totalCount', contacts.length);
    updateStatisticCounter('favoriteCount', favoriteContacts.length);
    updateStatisticCounter('emergencyCount', emergencyContacts.length);
    getElementById('contactsSummary').textContent = `Manage and organize your ${contacts.length} contacts`;
    renderContactCards();
    renderQuickContactList('favoritesList', favoriteContacts, 'No favorites yet');
    renderQuickContactList('emergencyList', emergencyContacts, 'No emergency contacts');
  }

  // Update the visible message and accessibility state; return true when valid.
  function updateFieldValidationMessage(fieldId, errorMessage) {
    getElementById(fieldId).setAttribute('aria-invalid', String(Boolean(errorMessage)));
    getElementById(fieldId + 'Error').textContent = errorMessage;
    getElementById(fieldId + 'Error').hidden = !errorMessage;
    return !errorMessage;
  }

  // Validate one field; exclude the contact being edited from duplicate checks.
  function validateContactField(fieldId) {
    const fieldValue = getElementById(fieldId).value.trim();
    let validationMessage = '';
    if (fieldId === 'contactName') {
      if (!fieldValue) validationMessage = 'Please enter a name for the contact.';
      else if (!/^[\p{L}][\p{L}\p{M} ]{1,49}$/u.test(fieldValue)) validationMessage = 'Name should contain only letters and spaces (2–50 characters).';
    }
    if (fieldId === 'contactPhone') {
      if (!fieldValue) validationMessage = 'Please enter a phone number.';
      else if (!/^(?:\+20|0020|20)?0?1[0125][0-9]{8}$/.test(fieldValue.replace(/[\s()-]/g, ''))) validationMessage = 'Please enter a valid Egyptian phone number (e.g., 01012345678).';
      else if (contacts.some(contact => contact.id !== editingContactId && normalizePhoneNumber(contact.phone) === normalizePhoneNumber(fieldValue))) validationMessage = 'A contact with this phone number already exists.';
    }
    if (fieldId === 'contactEmail' && fieldValue && (!/^[a-zA-Z0-9.!#$%&'*+\-/=?^_`{|}~]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(fieldValue) || /(^\.|\.\.|\.@)/.test(fieldValue) || !getElementById(fieldId).validity.valid)) validationMessage = 'Please enter a valid email address.';
    return updateFieldValidationMessage(fieldId, validationMessage);
  }

  function updateAvatarPreview(contact) {
    getElementById('avatarPreview').innerHTML = avatarDataUrl ? `<img src="${escapeHtml(avatarDataUrl)}" alt="Contact photo">` : contact ? escapeHtml(getNameInitials(contact.name)) : createIconMarkup('user');
  }

  // Reset stale form/upload state, then populate the form when editing a contact.
  function openContactModal(contact = null, triggerElement = getElementById('addContactBtn')) {
    contactFormElement.reset();
    editingContactId = contact?.id || null;
    avatarDataUrl = contact?.avatar || '';
    elementToRestoreFocus = triggerElement;
    avatarUploadVersion++;
    isAvatarUploading = false;
    getElementById('saveContactBtn').disabled = false;
    ['contactName', 'contactPhone', 'contactEmail'].forEach(id => updateFieldValidationMessage(id, ''));
    getElementById('avatarError').hidden = true;
    getElementById('formError').hidden = true;
    getElementById('modalTitle').textContent = contact ? 'Edit Contact' : 'Add New Contact';
    if (contact) {
      for (const field of ['Name', 'Phone', 'Email', 'Address', 'Group', 'Notes']) getElementById('contact' + field).value = contact[field.toLowerCase()];
      getElementById('contactFavorite').checked = contact.isFavorite;
      getElementById('contactEmergency').checked = contact.isEmergency;
    }
    updateAvatarPreview(contact);
    contactModalElement.showModal();
    getElementById('closeModalBtn').focus({ preventScroll: true });
    contactModalElement.scrollTop = 0;
  }

  function closeContactModal() { contactModalElement.close(); }
  // Invalidate pending uploads and return keyboard focus to the triggering button.
  function handleContactModalClose() {
    avatarUploadVersion++;
    isAvatarUploading = false;
    if (elementToRestoreFocus?.isConnected) elementToRestoreFocus.focus({ preventScroll: true });
    else getElementById('addContactBtn').focus({ preventScroll: true });
  }
  // Native dialog supplies focus trapping, Escape and background inertness.
  let pointerStartedOnBackdrop = false;
  function handleContactModalPointerDown(event) {
    pointerStartedOnBackdrop = event.target === contactModalElement && isPointerOutsideContactModal(event);
  }
  function handleContactModalBackdropClick(event) {
    if (pointerStartedOnBackdrop && event.target === contactModalElement && isPointerOutsideContactModal(event)) closeContactModal();
    pointerStartedOnBackdrop = false;
  }
  function isPointerOutsideContactModal(event) {
    const modalBounds = contactModalElement.getBoundingClientRect();
    return event.clientX < modalBounds.left || event.clientX > modalBounds.right || event.clientY < modalBounds.top || event.clientY > modalBounds.bottom;
  }

  // Validate all fields before creating or replacing a contact in local storage.
  function handleContactFormSubmit(event) {
    event.preventDefault();
    if (isAvatarUploading) return;
    const areFieldsValid = ['contactName', 'contactPhone', 'contactEmail'].map(validateContactField).every(Boolean);
    if (!areFieldsValid) { contactFormElement.querySelector('[aria-invalid="true"]').focus(); return; }
    const existingContact = contacts.find(contact => contact.id === editingContactId);
    const contact = {
      id: existingContact?.id || (crypto.randomUUID ? crypto.randomUUID() : `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`),
      name: getElementById('contactName').value.trim(), phone: getElementById('contactPhone').value.trim(),
      email: getElementById('contactEmail').value.trim(), address: getElementById('contactAddress').value.trim(),
      group: getElementById('contactGroup').value, notes: getElementById('contactNotes').value.trim(), avatar: avatarDataUrl,
      isFavorite: getElementById('contactFavorite').checked, isEmergency: getElementById('contactEmergency').checked,
      createdAt: existingContact?.createdAt || new Date().toISOString()
    };
    const isUpdatingContact = Boolean(editingContactId);
    const updatedContacts = isUpdatingContact ? contacts.map(storedContact => storedContact.id === editingContactId ? contact : storedContact) : [...contacts, contact];
    if (!saveContactsAndRefresh(updatedContacts)) return;
    closeContactModal();
    showContactAlert('success', isUpdatingContact ? 'Updated!' : 'Added!', `Contact has been ${isUpdatingContact ? 'updated' : 'added'} successfully.`, true);
  }

  // Crop the selected photo to a square and resize it to keep stored images small.
  async function handleAvatarFileChange(event) {
    const selectedImageFile = event.target.files[0];
    if (!selectedImageFile) return;
    const currentUploadVersion = ++avatarUploadVersion;
    isAvatarUploading = false;
    getElementById('saveContactBtn').disabled = false;
    getElementById('avatarError').hidden = true;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(selectedImageFile.type) || selectedImageFile.size > 5 * 1024 * 1024) {
      getElementById('avatarError').textContent = 'Choose a JPG, PNG, WebP or GIF image smaller than 5 MB.';
      getElementById('avatarError').hidden = false; event.target.value = ''; return;
    }
    isAvatarUploading = true;
    getElementById('saveContactBtn').disabled = true;
    const imageObjectUrl = URL.createObjectURL(selectedImageFile);
    try {
      const image = new Image(); image.src = imageObjectUrl; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
      const drawingContext = canvas.getContext('2d');
      const cropSideLength = Math.min(image.naturalWidth, image.naturalHeight);
      drawingContext.fillStyle = '#fff'; drawingContext.fillRect(0, 0, 256, 256);
      drawingContext.drawImage(image, (image.naturalWidth - cropSideLength) / 2, (image.naturalHeight - cropSideLength) / 2, cropSideLength, cropSideLength, 0, 0, 256, 256);
      // A newer upload or a closed modal makes this asynchronous result obsolete.
      if (currentUploadVersion !== avatarUploadVersion) return;
      avatarDataUrl = canvas.toDataURL('image/jpeg', .82); updateAvatarPreview();
    } catch {
      if (currentUploadVersion === avatarUploadVersion) { getElementById('avatarError').textContent = 'This image could not be opened. Please choose another photo.'; getElementById('avatarError').hidden = false; }
    } finally {
      URL.revokeObjectURL(imageObjectUrl);
      if (currentUploadVersion === avatarUploadVersion) { isAvatarUploading = false; getElementById('saveContactBtn').disabled = false; }
    }
  }

  // Event delegation also handles buttons on cards added after page load.
  async function handleContactActionClick(event) {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    const contactId = actionButton.closest('[data-id]').dataset.id;
    const contact = contacts.find(storedContact => storedContact.id === contactId);
    if (!contact) return;
    const actionName = actionButton.dataset.action;
    if (actionName === 'edit') { openContactModal(contact, actionButton); return; }
    if (actionName === 'delete') {
      const confirmationResult = await Swal.fire({ title: 'Delete Contact?', text: `Are you sure you want to delete ${contact.name}? This action cannot be undone.`, icon: 'warning', showCancelButton: true, confirmButtonColor: '#dc2626', cancelButtonColor: '#6b7280', confirmButtonText: 'Yes, delete it!', cancelButtonText: 'Cancel', focusCancel: true, heightAuto: false });
      if (confirmationResult.isConfirmed && saveContactsAndRefresh(contacts.filter(storedContact => storedContact.id !== contactId))) { getElementById('addContactBtn').focus({ preventScroll: true }); showContactAlert('success', 'Deleted!', 'Contact has been deleted.', true); }
      return;
    }
    const flagProperty = actionName === 'favorite' ? 'isFavorite' : 'isEmergency';
    if (saveContactsAndRefresh(contacts.map(storedContact => storedContact.id === contactId ? { ...storedContact, [flagProperty]: !storedContact[flagProperty] } : storedContact))) {
      const updatedContactCard = [...document.querySelectorAll('.contact-card')].find(card => card.dataset.id === contactId);
      const updatedActionButton = updatedContactCard?.querySelector(`[data-action="${actionName}"]`);
      updatedActionButton?.focus({ preventScroll: true });
      const isFlagEnabled = updatedActionButton?.getAttribute('aria-pressed') === 'true';
      animateElement(updatedActionButton?.querySelector('i'), isFlagEnabled ? [{ transform: 'scale(.65) rotate(-25deg)' }, { transform: 'scale(1.3) rotate(10deg)', offset: .55 }, { transform: 'scale(1) rotate(0)' }] : [{ transform: 'scale(.8)' }, { transform: 'scale(1)' }], { duration: isFlagEnabled ? 440 : 220 });
      if (isFlagEnabled) animateElement(updatedContactCard?.querySelector(actionName === 'favorite' ? '.badge-favorite' : '.badge-emergency'), [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.2)', opacity: 1, offset: .6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 400 });
    }
  }

  function handleAddContactClick() {
    openContactModal();
  }

  function handleContactFieldInput(event) {
    validateContactField(event.target.id);
  }

  function showNotificationsAlert() {
    showContactAlert('info', 'Notifications', 'You’re all caught up. No new notifications.');
  }

  function showStorageSettingsAlert() {
    showContactAlert('info', 'Contact storage', 'Your contacts and photos are saved automatically in this browser.');
  }

  // Reload changes saved in another tab using this same browser storage.
  function handleContactsStorageChange(event) {
    if (event.key === CONTACTS_STORAGE_KEY || event.key === null) {
      loadContactsFromStorage();
      renderContactDashboard();
    }
  }

  // Position the decorative ripple at the pointer and remove it when finished.
  function handleButtonPressRipple(event) {
    const button = event.target.closest('.button');
    if (!button || button.disabled || reducedMotionPreference.matches || event.button !== 0) return;
    button.querySelector('.press-ripple')?.remove();
    const buttonBounds = button.getBoundingClientRect();
    const rippleElement = document.createElement('span');
    rippleElement.className = 'press-ripple'; rippleElement.setAttribute('aria-hidden', 'true');
    rippleElement.style.setProperty('--ripple-size', `${Math.max(buttonBounds.width, buttonBounds.height) * 2}px`);
    rippleElement.style.setProperty('--ripple-x', `${event.clientX - buttonBounds.left}px`);
    rippleElement.style.setProperty('--ripple-y', `${event.clientY - buttonBounds.top}px`);
    button.append(rippleElement);
    rippleElement.addEventListener('animationend', () => rippleElement.remove(), { once: true });
  }

  function createFormStorageErrorMessage() {
    const errorMessageElement = document.createElement('p');
    errorMessageElement.id = 'formError';
    errorMessageElement.className = 'field-error';
    errorMessageElement.setAttribute('role', 'alert');
    errorMessageElement.hidden = true;
    contactFormElement.insertBefore(errorMessageElement, contactFormElement.querySelector('.form-actions'));
  }

  // Register each interaction once, using named handlers for easier navigation.
  function registerApplicationEventListeners() {
    reducedMotionPreference.addEventListener('change', handleMotionPreferenceChange);
    contactModalElement.addEventListener('close', handleContactModalClose);
    contactModalElement.addEventListener('pointerdown', handleContactModalPointerDown);
    contactModalElement.addEventListener('click', handleContactModalBackdropClick);
    contactFormElement.addEventListener('submit', handleContactFormSubmit);
    getElementById('avatarInput').addEventListener('change', handleAvatarFileChange);
    getElementById('contacts-grid').addEventListener('click', handleContactActionClick);
    getElementById('addContactBtn').addEventListener('click', handleAddContactClick);
    getElementById('closeModalBtn').addEventListener('click', closeContactModal);
    getElementById('cancelModalBtn').addEventListener('click', closeContactModal);
    getElementById('searchInput').addEventListener('input', renderContactCards);
    ['contactName', 'contactPhone', 'contactEmail'].forEach(fieldId => getElementById(fieldId).addEventListener('input', handleContactFieldInput));
    getElementById('notificationsBtn').addEventListener('click', showNotificationsAlert);
    getElementById('settingsBtn').addEventListener('click', showStorageSettingsAlert);
    window.addEventListener('storage', handleContactsStorageChange);
    document.addEventListener('pointerdown', handleButtonPressRipple);
  }

  function animateDashboardEntrance() {
    document.querySelectorAll('.stat-card').forEach((element, index) => animateElementEntrance(element, 60 + index * 65));
    animateElementEntrance(getElementById('contacts-header'), 160);
    document.querySelectorAll('.quick-panel').forEach((element, index) => animateElementEntrance(element, 220 + index * 70));
  }

  // Start only after all helpers and event handlers have been defined.
  createFormStorageErrorMessage();
  registerApplicationEventListeners();
  loadContactsFromStorage();
  renderContactDashboard();
  animateDashboardEntrance();
})();
