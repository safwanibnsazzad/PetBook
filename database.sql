-- ============================================================================
-- AniMed+ Pet Vaccination Management System
-- MySQL 8.0+ / MariaDB 10.5+ Database Schema & Seed Data
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `animed_plus`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `animed_plus`;

-- ----------------------------------------------------------------------------
-- 1. Owners (Users)
-- ----------------------------------------------------------------------------
DROP TABLE IF EXISTS `api_cache`;
DROP TABLE IF EXISTS `vaccine_share_links`;
DROP TABLE IF EXISTS `campaign_registrations`;
DROP TABLE IF EXISTS `appointments`;
DROP TABLE IF EXISTS `vaccine_doses`;
DROP TABLE IF EXISTS `vaccine_history`;
DROP TABLE IF EXISTS `vaccine_manufacturers`;
DROP TABLE IF EXISTS `vaccines`;
DROP TABLE IF EXISTS `campaigns`;
DROP TABLE IF EXISTS `doctor_reviews`;
DROP TABLE IF EXISTS `doctors`;
DROP TABLE IF EXISTS `clinics`;
DROP TABLE IF EXISTS `pets`;
DROP TABLE IF EXISTS `user_sessions`;
DROP TABLE IF EXISTS `owners`;

CREATE TABLE `owners` (
  `id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(40) DEFAULT 'Not provided',
  `location` VARCHAR(160) DEFAULT 'Not provided',
  `avatar` MEDIUMTEXT,
  `cookie_consent` TINYINT(1) NOT NULL DEFAULT 0,
  `cache_consent` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_owners_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. User Sessions (Cookie-backed PHP & API Sessions)
-- ----------------------------------------------------------------------------
CREATE TABLE `user_sessions` (
  `session_id` VARCHAR(128) NOT NULL,
  `owner_id` VARCHAR(32) NOT NULL,
  `csrf_token` VARCHAR(128) NOT NULL,
  `ip_address` VARCHAR(64) DEFAULT NULL,
  `user_agent` VARCHAR(255) DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`session_id`),
  KEY `idx_sessions_owner` (`owner_id`),
  KEY `idx_sessions_expires` (`expires_at`),
  CONSTRAINT `fk_sessions_owner` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Pets
-- ----------------------------------------------------------------------------
CREATE TABLE `pets` (
  `id` VARCHAR(32) NOT NULL,
  `owner_id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `date_of_birth` DATE NOT NULL,
  `species` VARCHAR(50) NOT NULL,
  `breed` VARCHAR(100) DEFAULT 'Unknown',
  `gender` VARCHAR(30) DEFAULT 'Unknown',
  `microchip` VARCHAR(64) DEFAULT 'N/A',
  `avatar` MEDIUMTEXT,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pets_owner` (`owner_id`),
  KEY `idx_pets_name` (`name`),
  CONSTRAINT `fk_pets_owner` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Clinics
-- ----------------------------------------------------------------------------
CREATE TABLE `clinics` (
  `id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `division` VARCHAR(80) NOT NULL,
  `district` VARCHAR(80) NOT NULL,
  `upazila` VARCHAR(80) NOT NULL,
  `address` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(40) NOT NULL,
  `email` VARCHAR(160) NOT NULL,
  `rating` DECIMAL(3,2) NOT NULL DEFAULT 0.00,
  `total_reviews` INT UNSIGNED NOT NULL DEFAULT 0,
  `is_open` TINYINT(1) NOT NULL DEFAULT 1,
  `open_hours` VARCHAR(80) NOT NULL,
  `services_json` JSON NOT NULL,
  `logo` TEXT,
  `images_json` JSON NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_clinics_location` (`division`, `district`, `upazila`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Doctors
-- ----------------------------------------------------------------------------
CREATE TABLE `doctors` (
  `id` VARCHAR(32) NOT NULL,
  `clinic_id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  `avatar` TEXT,
  `specialty` VARCHAR(120) NOT NULL,
  `degree` VARCHAR(160) NOT NULL,
  `university` VARCHAR(180) NOT NULL,
  `experience` VARCHAR(60) NOT NULL,
  `rating` DECIMAL(3,2) NOT NULL DEFAULT 0.00,
  `total_reviews` INT UNSIGNED NOT NULL DEFAULT 0,
  `status` ENUM('available','busy','offline') NOT NULL DEFAULT 'available',
  `whatsapp` VARCHAR(40) DEFAULT NULL,
  `facebook` VARCHAR(255) DEFAULT NULL,
  `email` VARCHAR(160) DEFAULT NULL,
  `about` TEXT,
  PRIMARY KEY (`id`),
  KEY `idx_doctors_clinic` (`clinic_id`),
  KEY `idx_doctors_status` (`status`),
  CONSTRAINT `fk_doctors_clinic` FOREIGN KEY (`clinic_id`) REFERENCES `clinics` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Doctor Reviews
-- ----------------------------------------------------------------------------
CREATE TABLE `doctor_reviews` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `doctor_id` VARCHAR(32) NOT NULL,
  `owner_id` VARCHAR(32) DEFAULT NULL,
  `reviewer_name` VARCHAR(120) NOT NULL,
  `reviewer_avatar` TEXT,
  `review_date` DATE NOT NULL,
  `rating` TINYINT UNSIGNED NOT NULL,
  `review_text` TEXT NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_reviews_doctor` (`doctor_id`),
  CONSTRAINT `fk_reviews_doctor` FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Vaccination Campaigns
-- ----------------------------------------------------------------------------
CREATE TABLE `campaigns` (
  `id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `organizer` VARCHAR(160) NOT NULL,
  `division` VARCHAR(80) NOT NULL,
  `district` VARCHAR(80) NOT NULL,
  `upazila` VARCHAR(80) NOT NULL,
  `address` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(40) NOT NULL,
  `email` VARCHAR(160) NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `start_time` VARCHAR(30) NOT NULL,
  `end_time` VARCHAR(30) NOT NULL,
  `status` ENUM('upcoming','ongoing','ended') NOT NULL DEFAULT 'upcoming',
  `campaign_type` ENUM('free','discounted') NOT NULL DEFAULT 'free',
  `vaccines_json` JSON NOT NULL,
  `target_pets` VARCHAR(120) NOT NULL,
  `description` TEXT,
  `images_json` JSON NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_campaigns_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Campaign Registrations
-- ----------------------------------------------------------------------------
CREATE TABLE `campaign_registrations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `campaign_id` VARCHAR(32) NOT NULL,
  `owner_id` VARCHAR(32) NOT NULL,
  `registered_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_campaign_owner` (`campaign_id`, `owner_id`),
  CONSTRAINT `fk_reg_campaign` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_reg_owner` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Vaccines Catalog
-- ----------------------------------------------------------------------------
CREATE TABLE `vaccines` (
  `id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `min_age_days` INT UNSIGNED NOT NULL DEFAULT 0,
  `interval_days` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_doses` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `validity_period` VARCHAR(16) NOT NULL DEFAULT '1yr',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Vaccine Manufacturers
-- ----------------------------------------------------------------------------
CREATE TABLE `vaccine_manufacturers` (
  `id` VARCHAR(32) NOT NULL,
  `vaccine_id` VARCHAR(32) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `min_price` INT UNSIGNED NOT NULL DEFAULT 0,
  `max_price` INT UNSIGNED NOT NULL DEFAULT 0,
  `code` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mfg_vaccine` (`vaccine_id`),
  CONSTRAINT `fk_mfg_vaccine` FOREIGN KEY (`vaccine_id`) REFERENCES `vaccines` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 11. Vaccine History (Pet Vaccination Records)
-- ----------------------------------------------------------------------------
CREATE TABLE `vaccine_history` (
  `id` VARCHAR(32) NOT NULL,
  `pet_id` VARCHAR(32) NOT NULL,
  `vaccine_id` VARCHAR(32) NOT NULL,
  `vaccine_name` VARCHAR(180) NOT NULL,
  `manufacturer_name` VARCHAR(160) NOT NULL,
  `clinic_name` VARCHAR(160) DEFAULT 'Not specified',
  `given_date` DATE DEFAULT NULL,
  `expiry_date` DATE DEFAULT NULL,
  `next_dose_date` DATE DEFAULT NULL,
  `status` ENUM('completed','running','expired') NOT NULL DEFAULT 'running',
  `dose_number` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `total_doses` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `validity_period` VARCHAR(16) NOT NULL DEFAULT '1yr',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_history_pet_status` (`pet_id`, `status`),
  KEY `idx_history_vaccine` (`vaccine_id`),
  CONSTRAINT `fk_history_pet` FOREIGN KEY (`pet_id`) REFERENCES `pets` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_history_vaccine` FOREIGN KEY (`vaccine_id`) REFERENCES `vaccines` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 12. Vaccine Doses (Individual Dose Tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE `vaccine_doses` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `history_id` VARCHAR(32) NOT NULL,
  `dose_num` TINYINT UNSIGNED NOT NULL,
  `due_date` DATE DEFAULT NULL,
  `given_date` DATE DEFAULT NULL,
  `status` ENUM('given','given-late','scheduled','overdue','not-given') NOT NULL DEFAULT 'scheduled',
  `age_at_dose` INT DEFAULT NULL,
  `batch_no` VARCHAR(64) DEFAULT NULL,
  `lot_no` VARCHAR(64) DEFAULT NULL,
  `clinic_name` VARCHAR(160) DEFAULT NULL,
  `vet_name` VARCHAR(140) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_doses_history` (`history_id`),
  KEY `idx_doses_status` (`status`),
  CONSTRAINT `fk_doses_history` FOREIGN KEY (`history_id`) REFERENCES `vaccine_history` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 13. Appointments
-- ----------------------------------------------------------------------------
CREATE TABLE `appointments` (
  `id` VARCHAR(32) NOT NULL,
  `owner_id` VARCHAR(32) NOT NULL,
  `target_type` ENUM('clinic','doctor') NOT NULL,
  `target_id` VARCHAR(32) NOT NULL,
  `status` ENUM('pending','accepted','completed','cancelled') NOT NULL DEFAULT 'accepted',
  `appointment_date` DATE NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_appt_owner` (`owner_id`, `target_type`, `target_id`),
  CONSTRAINT `fk_appt_owner` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 14. QR Vaccine Card Share Links (Public Vet Verification)
-- ----------------------------------------------------------------------------
CREATE TABLE `vaccine_share_links` (
  `token` VARCHAR(64) NOT NULL,
  `pet_id` VARCHAR(32) NOT NULL,
  `owner_id` VARCHAR(32) NOT NULL,
  `history_id` VARCHAR(32) DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `scan_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `last_scanned_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token`),
  KEY `idx_share_pet_owner` (`pet_id`, `owner_id`),
  KEY `idx_share_expires` (`expires_at`),
  CONSTRAINT `fk_share_pet` FOREIGN KEY (`pet_id`) REFERENCES `pets` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_share_owner` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 15. Server API Cache Table (High-Speed Response Cache)
-- ----------------------------------------------------------------------------
CREATE TABLE `api_cache` (
  `cache_key` VARCHAR(128) NOT NULL,
  `cache_value` MEDIUMTEXT NOT NULL,
  `etag` VARCHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`cache_key`),
  KEY `idx_cache_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SEED DATA
-- ============================================================================

-- Default Demo Owner (password: "password123" hashed via PHP password_hash BCRYPT)
INSERT INTO `owners` (`id`, `name`, `email`, `password_hash`, `phone`, `location`, `avatar`, `cookie_consent`, `cache_consent`) VALUES
('OWN-001', 'John Doe', 'john@AniMed+.com', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', '+880 1712-345678', 'Dhaka, Bangladesh', 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop', 0, 0);

-- Pets
INSERT INTO `pets` (`id`, `owner_id`, `name`, `date_of_birth`, `species`, `breed`, `gender`, `microchip`, `avatar`) VALUES
('PET-001', 'OWN-001', 'Buddy', '2022-06-01', 'dog', 'Golden Retriever', 'male', '98200012345678', 'https://images.unsplash.com/photo-1552053831-71594a27632d?w=100&h=100&fit=crop'),
('PET-002', 'OWN-001', 'Luna', '2023-01-15', 'cat', 'Persian', 'female', '98200012345679', 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=100&h=100&fit=crop'),
('PET-003', 'OWN-001', 'Rocky', '2024-03-10', 'dog', 'German Shepherd', 'male', '98200012345680', 'https://images.unsplash.com/photo-1589941013453-ec89f33b5e95?w=100&h=100&fit=crop'),
('PET-004', 'OWN-001', 'Milo', '2024-01-20', 'cat', 'Siamese', 'male', '98200012345681', 'https://images.unsplash.com/photo-1513245543132-31f507417b26?w=100&h=100&fit=crop'),
('PET-005', 'OWN-001', 'Bella', '2023-08-15', 'dog', 'Labrador', 'female', '98200012345682', 'https://images.unsplash.com/photo-1591769225440-811ad7d6eca6?w=100&h=100&fit=crop'),
('PET-006', 'OWN-001', 'Charlie', '2024-05-01', 'cat', 'Maine Coon', 'male', '98200012345683', 'https://images.unsplash.com/photo-1533738363-b7f9aef128ce?w=100&h=100&fit=crop'),
('PET-007', 'OWN-001', 'Max', '2022-12-25', 'dog', 'Beagle', 'male', '98200012345684', 'https://images.unsplash.com/photo-1537151608828-ea2b11777ee8?w=100&h=100&fit=crop'),
('PET-008', 'OWN-001', 'Tiny', '2026-05-15', 'dog', 'Pomeranian Puppy', 'female', '98200012345685', 'https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=100&h=100&fit=crop');

-- Clinics
INSERT INTO `clinics` (`id`, `name`, `division`, `district`, `upazila`, `address`, `phone`, `email`, `rating`, `total_reviews`, `is_open`, `open_hours`, `services_json`, `logo`, `images_json`) VALUES
('CLN-001', 'PetCare Hospital Dhaka', 'Dhaka', 'Dhaka', 'Tejgaon', 'House 15, Road 7, Tejgaon Industrial Area', '+880 1234-567890', 'info@petcarebd.com', 4.80, 124, 1, '9:00 AM - 9:00 PM', '["Vaccination","Surgery","Dental","Grooming","Emergency"]', 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=100&h=100&fit=crop', '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop","https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=400&h=300&fit=crop"]'),
('CLN-002', 'Paws & Claws Veterinary', 'Dhaka', 'Dhaka', 'Dhanmondi', 'House 32, Road 27, Dhanmondi R/A', '+880 1234-567891', 'contact@pawsclaws.bd', 4.60, 98, 1, '10:00 AM - 8:00 PM', '["Vaccination","General Checkup","Surgery","Pet Food"]', 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop', '["https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=400&h=300&fit=crop"]'),
('CLN-003', 'Animal Care Center', 'Dhaka', 'Gazipur', 'Gazipur Sadar', 'Station Road, Gazipur', '+880 1234-567892', 'care@animalcenter.bd', 4.30, 67, 0, '8:00 AM - 6:00 PM', '["Vaccination","Surgery","X-Ray"]', 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=100&h=100&fit=crop', '[]'),
('CLN-004', 'City Vet Clinic', 'Chittagong', 'Chittagong', 'Chittagong Sadar', 'O.R. Nizam Road, Chittagong', '+880 1234-567893', 'cityvet@ctg.bd', 4.50, 85, 1, '9:00 AM - 8:00 PM', '["Vaccination","Surgery","Grooming","Boarding"]', 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop', '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop"]'),
('CLN-005', 'Sylhet Pet Hospital', 'Sylhet', 'Sylhet', 'Sylhet Sadar', 'Zindabazar, Sylhet', '+880 1234-567894', 'sylhetpet@syl.bd', 4.20, 45, 1, '10:00 AM - 7:00 PM', '["Vaccination","General Checkup","Deworming"]', 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=100&h=100&fit=crop', '[]'),
('CLN-006', 'Khulna Animal Hospital', 'Khulna', 'Khulna', 'Khulna Sadar', 'KDA Avenue, Khulna', '+880 1234-567895', 'khulna@animal.bd', 4.40, 56, 0, '9:00 AM - 6:00 PM', '["Vaccination","Surgery","Emergency"]', 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop', '[]'),
('CLN-007', 'Rajshahi Pet Care', 'Rajshahi', 'Rajshahi', 'Rajshahi Sadar', 'Shaheb Bazar, Rajshahi', '+880 1234-567896', 'rajshahi@pet.bd', 4.10, 38, 1, '10:00 AM - 8:00 PM', '["Vaccination","Grooming","Pet Food"]', 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=100&h=100&fit=crop', '[]');

-- Doctors
INSERT INTO `doctors` (`id`, `clinic_id`, `name`, `avatar`, `specialty`, `degree`, `university`, `experience`, `rating`, `total_reviews`, `status`, `whatsapp`, `facebook`, `email`, `about`) VALUES
('DOC-001', 'CLN-001', 'Dr. Sarah Rahman', 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=200&h=200&fit=crop', 'Veterinary Surgeon', 'Doctor of Veterinary Medicine (DVM)', 'Bangladesh Agricultural University', '12 years', 4.90, 89, 'available', '+880 1712-345678', 'https://facebook.com/drsarahrahman', 'dr.sarah@petcarebd.com', 'Specialized in small animal surgery with over 12 years of experience. Expert in orthopedic and soft tissue surgeries.'),
('DOC-002', 'CLN-002', 'Dr. Kamal Hossain', 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop', 'Pet Dermatologist', 'DVM, PhD (Dermatology)', 'Chittagong Veterinary and Animal Sciences University', '8 years', 4.70, 56, 'busy', '+880 1812-345679', 'https://facebook.com/drkamalhossain', 'dr.kamal@pawsclaws.bd', 'Expert in pet skin conditions, allergies, and dermatological treatments. Published researcher in veterinary dermatology.'),
('DOC-003', 'CLN-001', 'Dr. Fatima Akter', 'https://images.unsplash.com/photo-1594824476967-48c8b964273f?w=200&h=200&fit=crop', 'Vaccination Specialist', 'DVM, Diploma (Immunology)', 'Sher-e-Bangla Agricultural University', '6 years', 4.80, 42, 'available', '+880 1912-345680', 'https://facebook.com/drfatimaakter', 'dr.fatima@petcarebd.com', 'Dedicated vaccination specialist with expertise in immunology and preventive care for pets.'),
('DOC-004', 'CLN-002', 'Dr. Arif Khan', 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=200&h=200&fit=crop', 'General Veterinarian', 'Doctor of Veterinary Medicine (DVM)', 'Bangladesh Agricultural University', '15 years', 4.60, 72, 'available', '+880 1712-345681', 'https://facebook.com/drarifkhan', 'dr.arif@pawsclaws.bd', 'Experienced general practitioner with 15 years in pet healthcare. Special interest in internal medicine.'),
('DOC-005', 'CLN-002', 'Dr. Nusrat Jahan', 'https://images.unsplash.com/photo-1651008376811-b90baee60c1f?w=200&h=200&fit=crop', 'Pet Nutritionist', 'DVM, MSc (Nutrition)', 'Bangladesh Agricultural University', '5 years', 4.50, 31, 'offline', '+880 1812-345682', 'https://facebook.com/drnusratjahan', 'dr.nusrat@pawsclaws.bd', 'Specialized in pet nutrition and dietary planning. Helps manage obesity, allergies, and special dietary needs.'),
('DOC-006', 'CLN-003', 'Dr. Rahim Uddin', 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=200&h=200&fit=crop', 'Orthopedic Surgeon', 'DVM, MS (Ortho)', 'Chittagong Veterinary and Animal Sciences University', '10 years', 4.40, 45, 'offline', '+880 1912-345683', 'https://facebook.com/drrahimuddin', 'dr.rahim@animalcenter.bd', 'Expert in orthopedic surgeries including fracture repair, joint replacement, and spinal surgeries.'),
('DOC-007', 'CLN-004', 'Dr. Hasan Mahmud', 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop', 'Exotic Animal Specialist', 'DVM, Certificate (Exotics)', 'Royal Veterinary College, UK', '9 years', 4.80, 38, 'available', '+880 1712-345684', 'https://facebook.com/drhasanmahmud', 'dr.hasan@cityvet.bd', 'Specialized in exotic pets including birds, reptiles, and small mammals. International training in exotic animal medicine.');

-- Doctor Reviews
INSERT INTO `doctor_reviews` (`doctor_id`, `reviewer_name`, `reviewer_avatar`, `review_date`, `rating`, `review_text`) VALUES
('DOC-001', 'Ahmed Khan', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=50&h=50&fit=crop', '2024-05-15', 5, 'Excellent surgeon! Saved my dog after a serious accident. Highly recommended.'),
('DOC-001', 'Fatima Begum', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=50&h=50&fit=crop', '2024-04-20', 5, 'Very professional and caring. Explained everything clearly before surgery.'),
('DOC-002', 'Rahim Uddin', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=50&h=50&fit=crop', '2024-06-01', 4, 'Good treatment for my cat skin allergy. Took a bit long but effective.'),
('DOC-003', 'John Doe', 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=50&h=50&fit=crop', '2024-05-20', 5, 'Very gentle with my puppy. Vaccination was quick and painless.'),
('DOC-004', 'Nusrat Jahan', 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=50&h=50&fit=crop', '2024-03-10', 5, 'Very experienced doctor. Diagnosed my dog issue quickly.'),
('DOC-005', 'Karim Ahmed', 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=50&h=50&fit=crop', '2024-02-15', 4, 'Great diet plan for my overweight cat. Lost 2kg in 3 months!'),
('DOC-006', 'Salma Khatun', 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=50&h=50&fit=crop', '2024-01-20', 4, 'Fixed my dog broken leg perfectly. Walking normally now.'),
('DOC-007', 'Tariq Islam', 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=50&h=50&fit=crop', '2024-04-10', 5, 'Best exotic vet in the city. Saved my parrot from a serious infection.');

-- Campaigns
INSERT INTO `campaigns` (`id`, `name`, `organizer`, `division`, `district`, `upazila`, `address`, `phone`, `email`, `start_date`, `end_date`, `start_time`, `end_time`, `status`, `campaign_type`, `vaccines_json`, `target_pets`, `description`, `images_json`) VALUES
('CMP-001', 'Free Rabies Vaccination Drive', 'PetCare Hospital Dhaka', 'Dhaka', 'Dhaka', 'Tejgaon', 'House 15, Road 7, Tejgaon Industrial Area', '+880 1234-567890', 'info@petcarebd.com', '2024-07-01', '2024-07-07', '9:00 AM', '5:00 PM', 'upcoming', 'free', '["Rabies Vaccine"]', 'Dogs & Cats', 'Free rabies vaccination for all pets. Bring your pet ID and previous vaccination records if available.', '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop","https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=400&h=300&fit=crop"]'),
('CMP-002', 'Discounted FMD Vaccination Camp', 'Paws & Claws Veterinary', 'Dhaka', 'Dhaka', 'Dhanmondi', 'House 32, Road 27, Dhanmondi R/A', '+880 1234-567891', 'contact@pawsclaws.bd', '2024-06-20', '2024-06-25', '10:00 AM', '6:00 PM', 'ongoing', 'discounted', '["FMD Vaccine"]', 'Cattle & Goats', '50% discount on FMD vaccination. Limited slots available. Register now!', '["https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=400&h=300&fit=crop"]'),
('CMP-003', 'Annual Pet Health Camp', 'Animal Care Center', 'Dhaka', 'Gazipur', 'Gazipur Sadar', 'Station Road, Gazipur', '+880 1234-567892', 'care@animalcenter.bd', '2024-05-01', '2024-05-05', '8:00 AM', '4:00 PM', 'ended', 'free', '["Rabies Vaccine","FMD Vaccine"]', 'All Pets', 'Complete health checkup and free vaccination camp. Registration closed.', '[]'),
('CMP-004', 'Pet Deworming Campaign', 'City Vet Clinic', 'Chittagong', 'Chittagong', 'Chittagong Sadar', 'O.R. Nizam Road, Chittagong', '+880 1234-567893', 'cityvet@ctg.bd', '2024-08-01', '2024-08-10', '9:00 AM', '3:00 PM', 'upcoming', 'free', '["Deworming"]', 'All Pets', 'Free deworming for all pets. Bring your pet for a quick checkup.', '[]'),
('CMP-005', 'Sylhet Vaccination Week', 'Sylhet Pet Hospital', 'Sylhet', 'Sylhet', 'Sylhet Sadar', 'Zindabazar, Sylhet', '+880 1234-567894', 'sylhetpet@syl.bd', '2024-06-15', '2024-06-22', '10:00 AM', '7:00 PM', 'ongoing', 'discounted', '["Rabies Vaccine","FMD Vaccine"]', 'Dogs, Cats & Cattle', 'Special vaccination week with 30% discount on all vaccines.', '[]'),
('CMP-006', 'Khulna Pet Health Drive', 'Khulna Animal Hospital', 'Khulna', 'Khulna', 'Khulna Sadar', 'KDA Avenue, Khulna', '+880 1234-567895', 'khulna@animal.bd', '2024-04-01', '2024-04-05', '9:00 AM', '6:00 PM', 'ended', 'free', '["General Checkup"]', 'All Pets', 'Free general health checkup for all pets in Khulna area.', '[]');

-- Vaccines
INSERT INTO `vaccines` (`id`, `name`, `min_age_days`, `interval_days`, `total_doses`, `validity_period`) VALUES
('rabies', 'Rabies Vaccine', 84, 0, 1, '1yr'),
('fmd', 'FMD Vaccine (Foot and Mouth Disease)', 90, 21, 2, '6mo'),
('brucellosis', 'Brucellosis Vaccine', 180, 30, 2, '1yr'),
('blackleg', 'Blackleg Vaccine', 60, 21, 2, '1yr'),
('anthrax', 'Anthrax Vaccine', 120, 0, 1, '1yr'),
('ibr', 'Infectious Bovine Rhinotracheitis (IBR) Vaccine', 150, 21, 2, '1yr'),
('bvd', 'Bovine Viral Diarrhea (BVD) Vaccine', 120, 21, 2, '1yr'),
('leptospirosis', 'Leptospirosis Vaccine', 90, 14, 2, '1yr'),
('dhpp', 'DHPP Vaccine (Distemper, Hepatitis, Parvovirus, Parainfluenza)', 42, 21, 3, '1yr');

-- Manufacturers
INSERT INTO `vaccine_manufacturers` (`id`, `vaccine_id`, `name`, `min_price`, `max_price`, `code`) VALUES
('rab-001', 'rabies', 'Zoetis (Rabvac 3)', 350, 550, 'RAB-ZOE-001'),
('rab-002', 'rabies', 'Merck Animal Health (Nobivac Rabies)', 400, 600, 'RAB-MER-002'),
('fmd-001', 'fmd', 'Boehringer Ingelheim (FMD-Vac)', 300, 500, 'FMD-BOE-001'),
('fmd-002', 'fmd', 'Indian Immunologicals (Raksha)', 250, 450, 'FMD-IND-002'),
('bru-001', 'brucellosis', 'CZ Veterinaria (Brucella Abortus)', 600, 900, 'BRU-CZV-001'),
('bru-002', 'brucellosis', 'Zoetis (Brucellosis Vaccine)', 650, 950, 'BRU-ZOE-002'),
('blk-001', 'blackleg', 'Zoetis (Ultrabac 7)', 280, 450, 'BLK-ZOE-001'),
('blk-002', 'blackleg', 'Merck Animal Health (Vision 7)', 300, 480, 'BLK-MER-002'),
('ant-001', 'anthrax', 'Zoetis (Anthrax Spore Vaccine)', 200, 350, 'ANT-ZOE-001'),
('ant-002', 'anthrax', 'Colorado Serum (Anthrax Vaccine)', 180, 320, 'ANT-COS-002'),
('ibr-001', 'ibr', 'Boehringer Ingelheim (Bovilis IBR)', 450, 700, 'IBR-BOE-001'),
('ibr-002', 'ibr', 'Merck Animal Health (Bovishield IBR)', 480, 750, 'IBR-MER-002'),
('bvd-001', 'bvd', 'Zoetis (Bovilis BVD)', 400, 650, 'BVD-ZOE-001'),
('bvd-002', 'bvd', 'Boehringer Ingelheim (Bovilis BVD)', 420, 680, 'BVD-BOE-002'),
('lep-001', 'leptospirosis', 'Zoetis (Leptoferm 5)', 350, 550, 'LEP-ZOE-001'),
('lep-002', 'leptospirosis', 'Merck Animal Health (Leptoshield)', 380, 580, 'LEP-MER-002'),
('dhpp-001', 'dhpp', 'Zoetis (Vanguard DHPP)', 400, 650, 'DHPP-ZOE-001'),
('dhpp-002', 'dhpp', 'Merck Animal Health (Nobivac DHPPi)', 420, 680, 'DHPP-MER-002');

-- Vaccine History (Dynamic Dates relative to CURDATE())
INSERT INTO `vaccine_history` (`id`, `pet_id`, `vaccine_id`, `vaccine_name`, `manufacturer_name`, `clinic_name`, `given_date`, `expiry_date`, `next_dose_date`, `status`, `dose_number`, `total_doses`, `validity_period`) VALUES
('HIST-001', 'PET-001', 'rabies', 'Rabies Vaccine', 'Zoetis (Rabvac 3)', 'PetCare Hospital Dhaka', DATE_SUB(CURDATE(), INTERVAL 60 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 60 DAY), INTERVAL 365 DAY), NULL, 'completed', 1, 1, '1yr'),
('HIST-002', 'PET-001', 'fmd', 'FMD Vaccine (Foot and Mouth Disease)', 'Boehringer Ingelheim (FMD-Vac)', 'Paws & Claws Veterinary', DATE_SUB(CURDATE(), INTERVAL 30 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 30 DAY), INTERVAL 180 DAY), NULL, 'completed', 2, 2, '6mo'),
('HIST-003', 'PET-001', 'brucellosis', 'Brucellosis Vaccine', 'CZ Veterinaria (Brucella Abortus)', 'Paws & Claws Veterinary', DATE_SUB(CURDATE(), INTERVAL 15 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 15 DAY), INTERVAL 365 DAY), DATE_ADD(CURDATE(), INTERVAL 1 DAY), 'running', 1, 2, '1yr'),
('HIST-004', 'PET-001', 'blackleg', 'Blackleg Vaccine', 'Zoetis (Ultrabac 7)', 'PetCare Hospital Dhaka', DATE_SUB(CURDATE(), INTERVAL 60 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 60 DAY), INTERVAL 365 DAY), DATE_SUB(CURDATE(), INTERVAL 39 DAY), 'running', 1, 2, '1yr'),
('HIST-005', 'PET-001', 'rabies', 'Rabies Vaccine', 'Merck Animal Health', 'City Vet Clinic', DATE_SUB(CURDATE(), INTERVAL 500 DAY), DATE_SUB(CURDATE(), INTERVAL 135 DAY), NULL, 'expired', 1, 1, '1yr'),
('HIST-006', 'PET-002', 'rabies', 'Rabies Vaccine', 'Zoetis (Rabvac 3)', 'PetCare Hospital Dhaka', DATE_SUB(CURDATE(), INTERVAL 45 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 45 DAY), INTERVAL 365 DAY), NULL, 'completed', 1, 1, '1yr'),
('HIST-007', 'PET-002', 'fmd', 'FMD Vaccine (Foot and Mouth Disease)', 'Boehringer Ingelheim (FMD-Vac)', 'Paws & Claws Veterinary', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 20 DAY), INTERVAL 180 DAY), NULL, 'completed', 2, 2, '6mo'),
('HIST-008', 'PET-002', 'rabies', 'Rabies Vaccine', 'Merck Animal Health', 'City Vet Clinic', DATE_SUB(CURDATE(), INTERVAL 400 DAY), DATE_SUB(CURDATE(), INTERVAL 35 DAY), NULL, 'expired', 1, 1, '1yr'),
('HIST-009', 'PET-003', 'fmd', 'FMD Vaccine (Foot and Mouth Disease)', 'Boehringer Ingelheim (FMD-Vac)', 'Paws & Claws Veterinary', DATE_SUB(CURDATE(), INTERVAL 250 DAY), DATE_SUB(CURDATE(), INTERVAL 70 DAY), NULL, 'expired', 2, 2, '6mo'),
('HIST-010', 'PET-004', 'rabies', 'Rabies Vaccine', 'Merck Animal Health (Nobivac Rabies)', 'City Vet Clinic', DATE_SUB(CURDATE(), INTERVAL 420 DAY), DATE_SUB(CURDATE(), INTERVAL 55 DAY), NULL, 'expired', 1, 1, '1yr'),
('HIST-011', 'PET-007', 'leptospirosis', 'Leptospirosis Vaccine', 'Merck Animal Health (Leptoshield)', 'Sylhet Pet Hospital', DATE_SUB(CURDATE(), INTERVAL 380 DAY), DATE_SUB(CURDATE(), INTERVAL 15 DAY), NULL, 'expired', 2, 2, '1yr'),
('HIST-012', 'PET-001', 'dhpp', 'DHPP Vaccine (Distemper, Hepatitis, Parvovirus, Parainfluenza)', 'Zoetis (Vanguard DHPP)', 'PetCare Hospital Dhaka', DATE_SUB(CURDATE(), INTERVAL 30 DAY), DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 30 DAY), INTERVAL 365 DAY), DATE_SUB(CURDATE(), INTERVAL 9 DAY), 'running', 1, 3, '1yr');

-- Vaccine Doses
INSERT INTO `vaccine_doses` (`history_id`, `dose_num`, `due_date`, `given_date`, `status`, `age_at_dose`, `batch_no`, `lot_no`, `clinic_name`, `vet_name`) VALUES
('HIST-001', 1, DATE_SUB(CURDATE(), INTERVAL 60 DAY), DATE_SUB(CURDATE(), INTERVAL 60 DAY), 'given', 730, 'BATCH-2024-001', 'LOT-A12345', 'PetCare Hospital Dhaka', 'Dr. Sarah Rahman'),
('HIST-002', 1, DATE_SUB(CURDATE(), INTERVAL 30 DAY), DATE_SUB(CURDATE(), INTERVAL 30 DAY), 'given', NULL, 'BATCH-2024-002', 'LOT-B67890', 'Paws & Claws Veterinary', 'Dr. Kamal Hossain'),
('HIST-002', 2, DATE_SUB(CURDATE(), INTERVAL 9 DAY), DATE_SUB(CURDATE(), INTERVAL 5 DAY), 'given-late', NULL, 'BATCH-2024-003', 'LOT-B67891', 'PetCare Hospital Dhaka', 'Dr. Fatima Akter'),
('HIST-003', 1, DATE_SUB(CURDATE(), INTERVAL 15 DAY), DATE_SUB(CURDATE(), INTERVAL 15 DAY), 'given', NULL, 'BATCH-2024-004', 'LOT-C11111', 'Paws & Claws Veterinary', 'Dr. Sarah Rahman'),
('HIST-003', 2, DATE_ADD(CURDATE(), INTERVAL 1 DAY), NULL, 'scheduled', NULL, NULL, NULL, NULL, NULL),
('HIST-004', 1, DATE_SUB(CURDATE(), INTERVAL 60 DAY), DATE_SUB(CURDATE(), INTERVAL 60 DAY), 'given', NULL, 'BATCH-2024-007', 'LOT-E33333', 'PetCare Hospital Dhaka', 'Dr. Arif Khan'),
('HIST-004', 2, DATE_SUB(CURDATE(), INTERVAL 39 DAY), NULL, 'overdue', NULL, NULL, NULL, NULL, NULL),
('HIST-005', 1, DATE_SUB(CURDATE(), INTERVAL 500 DAY), DATE_SUB(CURDATE(), INTERVAL 500 DAY), 'given', NULL, 'BATCH-2023-001', 'LOT-Z99999', 'City Vet Clinic', 'Dr. Hasan Mahmud'),
('HIST-006', 1, DATE_SUB(CURDATE(), INTERVAL 45 DAY), DATE_SUB(CURDATE(), INTERVAL 45 DAY), 'given', 500, 'BATCH-2024-010', 'LOT-D44444', 'PetCare Hospital Dhaka', 'Dr. Sarah Rahman'),
('HIST-007', 1, DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_SUB(CURDATE(), INTERVAL 20 DAY), 'given', NULL, 'BATCH-2024-011', 'LOT-E55555', 'Paws & Claws Veterinary', 'Dr. Kamal Hossain'),
('HIST-007', 2, DATE_ADD(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 3 DAY), 'given-late', NULL, 'BATCH-2024-012', 'LOT-E55556', 'PetCare Hospital Dhaka', 'Dr. Fatima Akter'),
('HIST-008', 1, DATE_SUB(CURDATE(), INTERVAL 400 DAY), DATE_SUB(CURDATE(), INTERVAL 400 DAY), 'given', NULL, 'BATCH-2023-005', 'LOT-Y88888', 'City Vet Clinic', 'Dr. Hasan Mahmud'),
('HIST-009', 1, DATE_SUB(CURDATE(), INTERVAL 250 DAY), DATE_SUB(CURDATE(), INTERVAL 250 DAY), 'given', NULL, 'BATCH-2023-020', 'LOT-F10001', 'Paws & Claws Veterinary', 'Dr. Kamal Hossain'),
('HIST-009', 2, DATE_SUB(CURDATE(), INTERVAL 229 DAY), DATE_SUB(CURDATE(), INTERVAL 225 DAY), 'given-late', NULL, 'BATCH-2023-021', 'LOT-F10002', 'PetCare Hospital Dhaka', 'Dr. Fatima Akter'),
('HIST-010', 1, DATE_SUB(CURDATE(), INTERVAL 420 DAY), DATE_SUB(CURDATE(), INTERVAL 420 DAY), 'given', NULL, 'BATCH-2023-030', 'LOT-G20001', 'City Vet Clinic', 'Dr. Hasan Mahmud'),
('HIST-011', 1, DATE_SUB(CURDATE(), INTERVAL 380 DAY), DATE_SUB(CURDATE(), INTERVAL 380 DAY), 'given', NULL, 'BATCH-2023-060', 'LOT-J50001', 'Sylhet Pet Hospital', 'Dr. Rahim Uddin'),
('HIST-011', 2, DATE_SUB(CURDATE(), INTERVAL 366 DAY), DATE_SUB(CURDATE(), INTERVAL 366 DAY), 'given', NULL, 'BATCH-2023-061', 'LOT-J50002', 'Sylhet Pet Hospital', 'Dr. Rahim Uddin'),
('HIST-012', 1, DATE_SUB(CURDATE(), INTERVAL 30 DAY), DATE_SUB(CURDATE(), INTERVAL 30 DAY), 'given', NULL, 'BATCH-2024-D1', 'LOT-DHPP-01', 'PetCare Hospital Dhaka', 'Dr. Sarah Rahman'),
('HIST-012', 2, DATE_SUB(CURDATE(), INTERVAL 9 DAY), NULL, 'overdue', NULL, NULL, NULL, NULL, NULL),
('HIST-012', 3, DATE_ADD(CURDATE(), INTERVAL 12 DAY), NULL, 'scheduled', NULL, NULL, NULL, NULL, NULL);

SET FOREIGN_KEY_CHECKS = 1;
