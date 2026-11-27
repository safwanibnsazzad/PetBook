<div class="photo-viewer-overlay" id="photoViewerOverlay" onclick="closePhotoViewer()">
        <button class="photo-viewer-close" onclick="event.stopPropagation(); closePhotoViewer()"><i class="fas fa-times"></i></button>
        <img src="" class="photo-viewer-img" id="photoViewerImg" alt="Full View">
        <div class="photo-viewer-caption" id="photoViewerCaption"></div>
    </div>
    <div class="review-form-overlay" id="reviewFormOverlay" onclick="closeReviewForm()">
        <div class="review-form-container" id="reviewFormContainer" onclick="event.stopPropagation()">
            <div class="review-form-header">
                <div class="review-form-title">Write a Review</div>
                <button class="review-form-close" onclick="closeReviewForm()"><i class="fas fa-times"></i></button>
            </div>
            <div style="text-align: center; margin-bottom: 0.5rem;">
                <div style="font-size: 0.85rem; color: var(--gray-500); font-weight: 600;" id="reviewTargetName">Dr. Sarah Rahman</div>
            </div>
            <div class="star-rating-input" id="starRatingInput">
                <i class="fas fa-star" data-rating="1" onclick="setReviewRating(1)"></i>
                <i class="fas fa-star" data-rating="2" onclick="setReviewRating(2)"></i>
                <i class="fas fa-star" data-rating="3" onclick="setReviewRating(3)"></i>
                <i class="fas fa-star" data-rating="4" onclick="setReviewRating(4)"></i>
                <i class="fas fa-star" data-rating="5" onclick="setReviewRating(5)"></i>
            </div>
            <textarea class="review-textarea" id="reviewTextInput" placeholder="Share your experience..."></textarea>
            <button class="review-submit-btn" onclick="submitReview()"><i class="fas fa-paper-plane" style="margin-right: 0.5rem;"></i> Submit Review</button>
        </div>
    </div>
    <!-- Logout confirmation modal -->
    <div class="logout-overlay" id="logoutOverlay" onclick="closeLogoutModal()">
        <div class="logout-container" id="logoutContainer" onclick="event.stopPropagation()">
            <div class="logout-icon"><i class="fas fa-sign-out-alt"></i></div>
            <div class="logout-title">Log Out?</div>
            <div class="logout-text">Are you sure you want to log out of your AniMed+ account? You can always log back in.</div>
            <div class="logout-actions">
                <button class="logout-btn-cancel" onclick="closeLogoutModal()">Cancel</button>
                <button class="logout-btn-confirm" onclick="confirmLogout()"><i class="fas fa-sign-out-alt" style="margin-right:0.4rem;"></i> Log Out</button>
            </div>
        </div>
    </div>
    <!-- Delete Full Page (confirmation + success in one modal) -->
    <div class="full-page-overlay" id="deleteSuccessPage" style="z-index:2600;">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeDeleteSuccessPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="deletePageTitle">Delete</div>
        </div>
        <div class="full-page-body" style="display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center;padding:2rem;">
            <div id="deleteConfirmState">
                <div class="delete-modal-icon" style="margin:0 auto 1rem;"><i class="fas fa-exclamation-triangle"></i></div>
                <h3 class="download-success-title" id="deleteSuccessTitle" style="margin-bottom:0.5rem;">Delete?</h3>
                <p class="download-success-text" id="deleteSuccessText" style="margin-bottom:1.5rem;">This action cannot be undone.</p>
                <div style="display:flex;gap:0.75rem;max-width:340px;margin:0 auto;">
                    <button class="btn-secondary-full" onclick="closeDeleteSuccessPage()" style="flex:1;">Cancel</button>
                    <button class="btn-primary-full" id="deleteModalConfirmBtn" onclick="confirmDeleteAction()" style="flex:1;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);"><i class="fas fa-trash-alt" style="margin-right:0.4rem;"></i> Delete</button>
                </div>
            </div>
            <div id="deleteSuccessState" style="display:none;">
                <div class="download-success-icon" style="margin-top:0;"><i class="fas fa-check"></i></div>
                <h3 class="download-success-title" id="deleteDoneTitle">Deleted Successfully!</h3>
                <p class="download-success-text" id="deleteDoneText">The record has been removed.</p>
                <button class="btn-primary-full" onclick="closeDeleteSuccessPage()" style="max-width:300px;">OK</button>
            </div>
        </div>
    </div>
    <div class="toast-container" id="toastContainer"></div>
    <div class="sidebar-overlay" id="sidebarOverlay" onclick="closeSidebar()"></div>
    <div class="sidebar" id="sidebar">
        <div class="sidebar-header">
            <button class="sidebar-close" onclick="closeSidebar()"><i class="fas fa-times"></i></button>
            <div class="sidebar-user">
                <img src="https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop" class="sidebar-user-avatar" alt="User" onclick="openPhotoViewer('https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=800&h=800&fit=crop', 'John Doe')" id="sidebarUserAvatar" style="cursor: pointer;">
                <div class="sidebar-user-info">
                    <div class="sidebar-user-name" id="sidebarUserName">John Doe</div>
                    <div class="sidebar-user-email" id="sidebarUserEmail">john@AniMed+.com</div>
                </div>
            </div>
        </div>
        <div class="sidebar-body">
            <div class="sidebar-section-title">Menu</div>
            <a href="#" class="sidebar-item active" onclick="closeAllOverlays(); closeSidebar(); return false;"><i class="fas fa-home"></i> Home</a>
            <a href="#" class="sidebar-item" onclick="openPetsListPage(); closeSidebar(); return false;"><i class="fas fa-paw"></i> My Pets</a>
            <a href="#" class="sidebar-item" onclick="openOwnerProfile(); closeSidebar(); return false;"><i class="fas fa-user-circle"></i> My Profile</a>
            <a href="#" class="sidebar-item" onclick="openCheckVaccineSheet(); closeSidebar(); return false;"><i class="fas fa-syringe"></i> Check Vaccines</a>
            <a href="#" class="sidebar-item" onclick="openHistorySheet(); closeSidebar(); return false;"><i class="fas fa-history"></i> Vaccine History</a>
            <a href="#" class="sidebar-item" onclick="openClinicsFullPage(); closeSidebar(); return false;"><i class="fas fa-hospital"></i> Find Clinic</a>
            <a href="#" class="sidebar-item" onclick="openDoctorsFullPage(); closeSidebar(); return false;"><i class="fas fa-user-md"></i> Find Doctor</a>
            <a href="#" class="sidebar-item" onclick="openCampaignsFullPage(); closeSidebar(); return false;"><i class="fas fa-bullhorn"></i> Vaccine Campaigns</a>
            <div class="sidebar-section-title">Settings</div>
            <a href="#settings" class="sidebar-item" onclick="openSettingsPage(); closeSidebar(); return false;"><i class="fas fa-cog"></i> Settings</a>
            <a href="#" class="sidebar-item" onclick="showToast('Support: support@animedplus.com', 'info'); closeSidebar(); return false;"><i class="fas fa-question-circle"></i> Help & Support</a>
        </div>
        <div class="sidebar-footer">
            <a class="sidebar-logout" onclick="openLogoutModal()"><i class="fas fa-sign-out-alt"></i> Log Out</a>
        </div>
    </div>
    <div class="app-header">
        <div class="header-left">
            <button class="hamburger-btn" onclick="openSidebar()" aria-label="Menu"><i class="fas fa-bars"></i></button>
            <div class="header-brand">
                <div class="header-logo-icon"><i class="fas fa-syringe"></i></div>
                <div class="header-title-group">
                    <div class="header-title">Vaccination Dashboard</div>
                    <div class="header-subtitle">Keep your pet protected</div>
                </div>
            </div>
        </div>
        <div class="header-right">
            <button class="header-icon-btn" onclick="openHistorySheet()" aria-label="Vaccine History" title="Vaccine History"><i class="fas fa-bell"></i><span class="badge"></span></button>
        </div>
    </div>
    <div class="main-content">
        <div class="animate-in delay-1" style="padding-top: 0.5rem;">
            <div class="welcome-greeting" id="welcomeGreeting">Hi, John 👋</div>
            <div class="welcome-sub">Manage your pet's vaccinations</div>
        </div>
        <div id="reminderCardContainer" class="animate-in delay-1"></div>
    </div>
    <nav class="bottom-nav">
        <a href="#" class="nav-item active" onclick="closeAllOverlays(); return false;"><i class="fas fa-home"></i><span>Home</span></a>
        <a href="#" class="nav-item" onclick="openCheckVaccineSheet(); return false;"><i class="fas fa-syringe"></i><span>Vaccines</span></a>
        <a href="#" class="nav-item" onclick="openPetsListPage(); return false;"><i class="fas fa-paw"></i><span>Profile</span></a>
        <a href="#settings" class="nav-item" onclick="openSettingsPage(); return false;"><i class="fas fa-cog"></i><span>Settings</span></a>
    </nav>

    <!-- Cookie & Cache Acceptance Banner (non-intrusive, uses existing CSS tokens) -->
    <div id="cookieConsentBanner" style="display:none; position:fixed; bottom:76px; left:1rem; right:1rem; z-index:3500; background:var(--white); border:2px solid var(--gray-200); border-radius:var(--radius-md); box-shadow:var(--shadow-xl); padding:1rem 1.25rem; max-width:520px; margin:0 auto;">
        <div style="display:flex; align-items:flex-start; gap:0.85rem;">
            <div style="width:42px; height:42px; border-radius:12px; background:var(--primary-light); color:var(--primary); display:flex; align-items:center; justify-content:center; font-size:1.15rem; flex-shrink:0;">
                <i class="fas fa-cookie-bite"></i>
            </div>
            <div style="flex:1; min-width:0;">
                <div style="font-weight:800; font-size:0.95rem; color:var(--dark); margin-bottom:0.2rem;">Cookies &amp; Fast Cache Acceptance</div>
                <div style="font-size:0.8rem; color:var(--gray-500); font-weight:500; line-height:1.45; margin-bottom:0.75rem;">
                    We use secure session cookies and local/server caching for instant page loading and seamless pet record syncing.
                </div>
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                    <button class="btn-primary-full" onclick="acceptConsent(true, true)" style="flex:1; padding:0.6rem 0.9rem; font-size:0.85rem;">Accept Cookies &amp; Cache</button>
                    <button class="btn-secondary-full" onclick="acceptConsent(false, false)" style="flex:1; padding:0.6rem 0.9rem; font-size:0.85rem;">Essential Only</button>
                </div>
            </div>
        </div>
    </div>

    <!-- Settings Full Page (Cookies, Cache, Performance & SQL Export) -->
    <div class="full-page-overlay" id="settingsPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeSettingsPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Settings &amp; Performance</div>
        </div>
        <div class="full-page-body" id="settingsBody" style="padding: 1.25rem;"></div>
    </div>

    <!-- Login / Register Full Page (Initial view & shown after Logout or Account Delete) -->
    <div class="full-page-overlay active" id="authPage" style="z-index: 4500; left: 0; width: 100%;">
        <div class="full-page-header">
            <div class="header-logo-icon" style="margin-right:0.25rem;"><i class="fas fa-syringe"></i></div>
            <div class="full-page-title">AniMed+ Account Sign In</div>
        </div>
        <div class="full-page-body" id="authBody" style="padding: 1.5rem 1.25rem; max-width: 440px; margin: 0 auto; width: 100%;"></div>
    </div>

    <!-- Pets List Full Page -->
    <div class="full-page-overlay" id="petsListPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closePetsListPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">My Pets</div>
            <button class="full-page-back-btn" style="background:var(--primary-light);color:var(--primary);" onclick="openAddPetForm()"><i class="fas fa-plus"></i></button>
        </div>
        <div class="full-page-body" id="petsListBody">
            <div id="petsListSearchContainer" style="padding: 0.75rem 1.25rem 0;"></div>
            <div class="search-content-wrapper" id="petsListContent" style="padding: 0.75rem 1.25rem;"></div>
            <div class="pagination-bar" id="petsListPagination"></div>
            <div class="pagination-info" id="petsListPaginationInfo"></div>
        </div>
    </div>

    <!-- Pet Detail Full Page -->
    <div class="full-page-overlay" id="petDetailPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closePetDetailPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="petDetailTitle">Pet Details</div>
            <button class="full-page-back-btn" style="width:auto;padding:0 0.85rem;gap:0.4rem;background:var(--primary-light);color:var(--primary);font-family:'Outfit',sans-serif;font-weight:700;font-size:0.85rem;" onclick="editPetFromDetail()"><i class="fas fa-edit"></i> Edit</button>
        </div>
        <div class="full-page-body" id="petDetailBody"></div>
    </div>

    <!-- Add/Edit Pet Form Full Page -->
    <div class="full-page-overlay" id="petFormPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closePetFormPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="petFormTitle">Add Pet</div>
        </div>
        <div class="full-page-body" id="petFormBody" style="padding: 1.25rem;"></div>
    </div>

    <!-- Administer Vaccine Full Page -->
    <div class="full-page-overlay" id="administerVaccinePage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeAdministerVaccinePage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="administerVaccineTitle">Vaccine Administration</div>
        </div>
        <div class="full-page-body" id="administerVaccineBody" style="padding: 1.25rem;"></div>
    </div>

    <!-- Owner Profile Page -->
    <div class="full-page-overlay" id="ownerProfilePage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeOwnerProfile()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="ownerProfileTitle">My Profile</div>
            <button class="full-page-back-btn" style="background:var(--primary-light);color:var(--primary);" onclick="openOwnerProfileForm()"><i class="fas fa-edit"></i></button>
        </div>
        <div class="full-page-body" id="ownerProfileBody"></div>
    </div>
    <!-- Owner Profile Form -->
    <div class="full-page-overlay" id="ownerFormPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeOwnerFormPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="ownerFormTitle">Edit Profile</div>
        </div>
        <div class="full-page-body" id="ownerFormBody" style="padding: 1.25rem;"></div>
    </div>

    <div class="full-page-overlay" id="clinicsListPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeClinicsFullPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Find Clinic</div>
        </div>
        <div class="full-page-body" id="clinicsListBody">
            <div class="sticky-search-bar" style="padding: 0.5rem 1.25rem;">
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <div class="full-page-search-input-wrapper" style="flex: 1;">
                        <i class="fas fa-search search-icon"></i>
                        <input type="text" class="full-page-search-input" id="clinicsSearchInput" placeholder="Search clinics by name, location..." oninput="handleClinicsSearch(this.value)">
                        <button class="full-page-search-clear hidden" id="clinicsSearchClear" onclick="document.getElementById('clinicsSearchInput').value=''; handleClinicsSearch('')"><i class="fas fa-times"></i></button>
                    </div>
                </div>
            </div>
            <div class="search-content-wrapper" id="clinicsListContent" style="padding: 0 1.25rem 0.5rem;"></div>
            <div class="pagination-bar" id="clinicsPagination"></div>
            <div class="pagination-info" id="clinicsPaginationInfo"></div>
        </div>
    </div>
    <div class="full-page-overlay" id="doctorsListPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeDoctorsFullPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Find Doctor</div>
        </div>
        <div class="full-page-body" id="doctorsListBody">
            <div class="sticky-search-bar" style="padding: 0.5rem 1.25rem;">
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <div class="full-page-search-input-wrapper" style="flex: 1;">
                        <i class="fas fa-search search-icon"></i>
                        <input type="text" class="full-page-search-input" id="doctorsSearchInput" placeholder="Search doctors by name, specialty..." oninput="handleDoctorsSearch(this.value)">
                        <button class="full-page-search-clear hidden" id="doctorsSearchClear" onclick="document.getElementById('doctorsSearchInput').value=''; handleDoctorsSearch('')"><i class="fas fa-times"></i></button>
                    </div>
                </div>
            </div>
            <div class="search-content-wrapper" id="doctorsListContent" style="padding: 0 1.25rem 0.5rem;"></div>
            <div class="pagination-bar" id="doctorsPagination"></div>
            <div class="pagination-info" id="doctorsPaginationInfo"></div>
        </div>
    </div>
    <div class="full-page-overlay" id="campaignsListPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeCampaignsFullPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Find Campaign</div>
        </div>
        <div class="full-page-body" id="campaignsListBody">
            <div class="sticky-search-bar" style="padding: 0.5rem 1.25rem;">
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <div class="full-page-search-input-wrapper" style="flex: 1;">
                        <i class="fas fa-search search-icon"></i>
                        <input type="text" class="full-page-search-input" id="campaignsSearchInput" placeholder="Search campaigns by name, type..." oninput="handleCampaignsSearch(this.value)">
                        <button class="full-page-search-clear hidden" id="campaignsSearchClear" onclick="document.getElementById('campaignsSearchInput').value=''; handleCampaignsSearch('')"><i class="fas fa-times"></i></button>
                    </div>
                </div>
            </div>
            <div class="search-content-wrapper" id="campaignsListContent" style="padding: 0 1.25rem 0.5rem;"></div>
            <div class="pagination-bar" id="campaignsPagination"></div>
            <div class="pagination-info" id="campaignsPaginationInfo"></div>
        </div>
    </div>
    <div class="full-page-overlay" id="clinicProfilePage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeClinicProfile()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="clinicProfileTitle">Clinic Profile</div>
        </div>
        <div class="full-page-body" id="clinicProfileBody"></div>
    </div>
    <div class="full-page-overlay" id="doctorProfilePage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeDoctorProfile()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="doctorProfileTitle">Doctor Profile</div>
        </div>
        <div class="full-page-body" id="doctorProfileBody"></div>
    </div>
    <div class="full-page-overlay" id="appointmentSuccessPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeAppointmentSuccess()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Appointment Sent</div>
        </div>
        <div class="full-page-body" style="display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; padding: 2rem;">
            <div class="success-icon"><i class="fas fa-check"></i></div>
            <h3 class="success-title">Appointment Request Sent!</h3>
            <p class="success-text" id="appointmentSuccessText">Your appointment request has been sent successfully.</p>
            <button class="btn-primary-full" onclick="closeAppointmentSuccess()" style="max-width: 300px;">Back to Profile</button>
        </div>
    </div>
    <div class="full-page-overlay" id="checkVaccineFullPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeCheckVaccineFullPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="checkVaccineFullTitle">Check Eligible Vaccines</div>
        </div>
        <div class="full-page-body" id="checkVaccineFullBody">
            <div class="step-section active" id="check-full-step-select-pet">
                <p class="step-section-title">Choose which pet to check eligible vaccines for</p>
                <div class="pet-selection-wrapper" id="checkFullPetSelectionList"></div>
                <div class="pagination-bar" id="checkFullPetPagination"></div>
                <div class="pagination-info" id="checkFullPetPaginationInfo"></div>
            </div>
            <div class="step-section" id="check-full-step-vaccine-list">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToCheckFullStep('check-full-step-select-pet')"><i class="fas fa-arrow-left"></i> Back to Pets</button>
                </div>
                <div class="tab-bar" id="checkFullVaccineTabBar">
                    <button class="tab-btn active" onclick="switchCheckFullVaccineTab('eligible')">Eligible</button>
                    <button class="tab-btn" onclick="switchCheckFullVaccineTab('ineligible')">Ineligible</button>
                </div>
                <div class="check-vaccine-list-wrapper" id="checkFullVaccineListWrapper">
                    <div id="checkFullEligibleVaccinePanel"></div>
                    <div id="checkFullIneligibleVaccinePanel" style="display: none;"></div>
                </div>
                <div class="pagination-bar" id="checkFullVaccinePagination"></div>
                <div class="pagination-info" id="checkFullVaccinePaginationInfo"></div>
            </div>
            <div class="step-section" id="check-full-step-manufacturer">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToCheckFullStep('check-full-step-vaccine-list')"><i class="fas fa-arrow-left"></i> Back to Vaccines</button>
                </div>
                <div class="manufacturer-header">
                    <div class="manufacturer-header-icon"><i class="fas fa-syringe"></i></div>
                    <div>
                        <div class="manufacturer-header-title" id="checkFullMfgVaccineName">Vaccine Name</div>
                        <div class="manufacturer-header-subtitle">Available manufacturers</div>
                    </div>
                </div>
                <div class="check-vaccine-list-wrapper" id="checkFullManufacturerList"></div>
            </div>
            <div class="step-section" id="check-full-step-mfg-detail">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToCheckFullStep('check-full-step-manufacturer')"><i class="fas fa-arrow-left"></i> Back to Manufacturers</button>
                </div>
                <div class="check-vaccine-list-wrapper" id="checkFullMfgDetailContent"></div>
            </div>
        </div>
    </div>
    <div class="full-page-overlay" id="historyFullPage">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeHistoryFullPage()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title" id="historyFullTitle">Vaccine History</div>
        </div>
        <div class="full-page-body" id="historyFullBody">
            <div class="step-section active" id="history-full-step-pet">
                <p class="step-section-title">Select a pet to view vaccination history</p>
                <div class="pet-selection-wrapper" id="historyFullPetSelectionList"></div>
                <div class="pagination-bar" id="historyFullPetPagination"></div>
                <div class="pagination-info" id="historyFullPetPaginationInfo"></div>
            </div>
            <div class="step-section" id="history-full-step-list">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToHistoryFullStep('history-full-step-pet')"><i class="fas fa-arrow-left"></i> Back to Pets</button>
                </div>
                <div class="tab-bar" style="margin: 0 1.25rem 1rem;">
                    <button class="tab-btn active" onclick="switchHistoryFullTab('completed')">Completed</button>
                    <button class="tab-btn" onclick="switchHistoryFullTab('running')">Running</button>
                    <button class="tab-btn" onclick="switchHistoryFullTab('expired')">Expired</button>
                </div>
                <div class="history-content-area">
                    <div class="history-list-wrapper" id="historyListWrapper">
                        <div id="historyFullCompletedPanel"></div>
                        <div id="historyFullRunningPanel" style="display: none;"></div>
                        <div id="historyFullExpiredPanel" style="display: none;"></div>
                    </div>
                    <div class="pagination-bar" id="historyPagination"></div>
                    <div class="pagination-info" id="historyPaginationInfo"></div>
                </div>
            </div>
            <div class="step-section vaccine-detail-view" id="history-full-step-detail">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToHistoryFullStep('history-full-step-list')"><i class="fas fa-arrow-left"></i> Back to List</button>
                </div>
                <div class="history-list-wrapper" id="historyFullVaccineDetailContent"></div>
            </div>
            <div class="step-section" id="history-full-step-download">
                <div style="padding: 0.75rem 1.25rem 0;">
                    <button class="step-back-btn" onclick="goToHistoryFullStep('history-full-step-list')"><i class="fas fa-arrow-left"></i> Back to History</button>
                </div>
                <div class="history-list-wrapper" id="historyFullDownloadConfirmContent"></div>
            </div>
            <div class="step-section download-success-inline" id="history-full-step-download-success">
                <div style="padding: 0 1.25rem;">
                    <div class="download-success-icon"><i class="fas fa-check"></i></div>
                    <h3 class="download-success-title">Downloaded Successfully!</h3>
                    <p class="download-success-text">Your pet's vaccine card has been downloaded successfully.</p>
                    <button class="btn-primary-full" onclick="goToHistoryFullStep('history-full-step-list')" style="max-width: 100%;">Back to History</button>
                </div>
            </div>
        </div>
        <div id="historyFullBottomBar" style="display: none; position: fixed; bottom: 0; left: 0; right: 0; background: var(--white); z-index: 50; padding: 0 1.25rem 1.25rem;">
            <div style="height: 2px; background: linear-gradient(90deg, var(--warning) 0%, #FBBF24 50%, var(--warning) 100%); border-radius: 2px; margin-bottom: 0.75rem;"></div>
            <button class="history-download-btn" id="historyFullDownloadBtn" onclick="openHistoryFullDownloadConfirm()" style="margin-bottom: 0;"><i class="fas fa-id-card"></i> Download Vaccine Card</button>
        </div>
    </div>

    <!-- Individual Vaccine Card Download Success Modal -->
    <div class="full-page-overlay" id="individualDownloadSuccessPage" style="z-index:2600;">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeIndividualDownloadSuccess()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Download Complete</div>
        </div>
        <div class="full-page-body" style="display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; padding: 2rem;">
            <div class="download-success-icon" style="margin-top:0;"><i class="fas fa-check"></i></div>
            <h3 class="download-success-title" id="individualDownloadTitle">Downloaded Successfully!</h3>
            <p class="download-success-text" id="individualDownloadText">Your vaccine card has been downloaded successfully.</p>
            <button class="btn-primary-full" onclick="closeIndividualDownloadSuccess()" style="max-width: 300px;">OK</button>
        </div>
    </div>

    <!-- Vet QR Verification Live Preview Modal -->
    <div class="full-page-overlay" id="qrVetPreviewPage" style="z-index: 2650;">
        <div class="full-page-header">
            <button class="full-page-back-btn" onclick="closeQrVetPreview()"><i class="fas fa-arrow-left"></i></button>
            <div class="full-page-title">Vet Scan Preview</div>
        </div>
        <div class="full-page-body" id="qrVetPreviewBody" style="padding: 1.25rem;"></div>
    </div>
