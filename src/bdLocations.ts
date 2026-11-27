export interface BdDistrictData {
  name: string;
  upazilas: string[];
  postOffices: string[];
}

export interface BdDivisionData {
  name: string;
  districts: BdDistrictData[];
}

export const BD_DIVISIONS: BdDivisionData[] = [
  {
    name: 'Dhaka',
    districts: [
      {
        name: 'Dhaka',
        upazilas: [
          'Adabor',
          'Badda',
          'Banani',
          'Bangshal',
          'Bimanbandar',
          'Cantonment',
          'Chawkbazar',
          'Dakshinkhan',
          'Darus Salam',
          'Demra',
          'Dhamrai',
          'Dhanmondi',
          'Dohar',
          'Gendaria',
          'Gulshan',
          'Hazaribagh',
          'Jatrabari',
          'Kadamtali',
          'Kafrul',
          'Kalabagan',
          'Kamrangirchar',
          'Keraniganj',
          'Khilgaon',
          'Khilkhet',
          'Kotwali',
          'Lalbagh',
          'Mirpur',
          'Mohammadpur',
          'Motijheel',
          'Mugda',
          'Nawabganj',
          'New Market',
          'Pallabi',
          'Paltan',
          'Ramna',
          'Rampura',
          'Sabujbagh',
          'Savar',
          'Shah Ali',
          'Shahbagh',
          'Shahjahanpur',
          'Sher-e-Bangla Nagar',
          'Shyampur',
          'Sutrapur',
          'Tejgaon',
          'Turag',
          'Uttara',
          'Uttarkhan',
          'Vatara',
          'Wari',
        ],
        postOffices: [
          'Dhaka GPO - 1000',
          'Dhaka Sadar - 1100',
          'Dhanmondi - 1209',
          'New Market - 1205',
          'Mohammadpur - 1207',
          'Gulshan - 1212',
          'Banani - 1213',
          'Tejgaon - 1215',
          'Mirpur - 1216',
          'Khilgaon - 1219',
          'Motijheel - 1223',
          'Uttara - 1230',
          'Cantonment - 1206',
          'Keraniganj - 1310',
          'Nawabganj - 1320',
          'Dohar - 1330',
          'Savar - 1340',
          'Dhamrai - 1350',
        ],
      },
      {
        name: 'Faridpur',
        upazilas: ['Alfadanga', 'Bhanga', 'Boalmari', 'Charbhadrasan', 'Faridpur Sadar', 'Madhukhali', 'Nagarkanda', 'Sadarpur', 'Saltha'],
        postOffices: [
          'Faridpur Sadar - 7800',
          'Alfadanga - 7870',
          'Bhanga - 7830',
          'Boalmari - 7860',
          'Charbhadrasan - 7810',
          'Madhukhali - 7850',
          'Nagarkanda - 7840',
          'Sadarpur - 7820',
        ],
      },
      {
        name: 'Gazipur',
        upazilas: ['Gazipur Sadar', 'Kaliakair', 'Kaliganj', 'Kapasia', 'Sreepur', 'Tongi'],
        postOffices: [
          'Gazipur Sadar - 1700',
          'Joydebpur - 1700',
          'Tongi - 1710',
          'Kaliganj - 1720',
          'Kapasia - 1730',
          'Sreepur - 1740',
          'Kaliakair - 1750',
        ],
      },
      {
        name: 'Gopalganj',
        upazilas: ['Gopalganj Sadar', 'Kashiani', 'Kotalipara', 'Muksudpur', 'Tungipara'],
        postOffices: [
          'Gopalganj Sadar - 8100',
          'Muksudpur - 8140',
          'Kashiani - 8130',
          'Kotalipara - 8110',
          'Tungipara - 8120',
        ],
      },
      {
        name: 'Kishoreganj',
        upazilas: [
          'Austagram',
          'Bajitpur',
          'Bhairab',
          'Hossainpur',
          'Itna',
          'Karimganj',
          'Katiadi',
          'Kishoreganj Sadar',
          'Kuliarchar',
          'Mithamain',
          'Nikli',
          'Pakundia',
          'Tarail',
        ],
        postOffices: [
          'Kishoreganj Sadar - 2300',
          'Karimganj - 2310',
          'Tarail - 2316',
          'Hossainpur - 2320',
          'Pakundia - 2326',
          'Katiadi - 2330',
          'Bajitpur - 2336',
          'Kuliarchar - 2340',
          'Bhairab - 2350',
          'Nikli - 2360',
        ],
      },
      {
        name: 'Madaripur',
        upazilas: ['Kalkini', 'Madaripur Sadar', 'Rajoir', 'Shibchar', 'Dasar'],
        postOffices: [
          'Madaripur Sadar - 7900',
          'Rajoir - 7910',
          'Kalkini - 7920',
          'Shibchar - 7930',
        ],
      },
      {
        name: 'Manikganj',
        upazilas: ['Daulatpur', 'Ghior', 'Harirampur', 'Manikganj Sadar', 'Saturia', 'Shibalaya', 'Singair'],
        postOffices: [
          'Manikganj Sadar - 1800',
          'Saturia - 1810',
          'Singair - 1820',
          'Harirampur - 1830',
          'Ghior - 1840',
          'Shibalaya - 1850',
          'Daulatpur - 1860',
        ],
      },
      {
        name: 'Munshiganj',
        upazilas: ['Gazaria', 'Lohajang', 'Munshiganj Sadar', 'Sirajdikhan', 'Sreenagar', 'Tongibari'],
        postOffices: [
          'Munshiganj Sadar - 1500',
          'Gazaria - 1510',
          'Tongibari - 1520',
          'Lohajang - 1530',
          'Sirajdikhan - 1540',
          'Sreenagar - 1550',
        ],
      },
      {
        name: 'Narayanganj',
        upazilas: ['Araihazar', 'Bandar', 'Narayanganj Sadar', 'Rupganj', 'Sonargaon', 'Siddhirganj', 'Fatullah'],
        postOffices: [
          'Narayanganj Sadar - 1400',
          'Bandar - 1410',
          'Fatullah - 1420',
          'Siddhirganj - 1430',
          'Sonargaon - 1440',
          'Araihazar - 1450',
          'Rupganj - 1460',
        ],
      },
      {
        name: 'Narsingdi',
        upazilas: ['Belabo', 'Monohardi', 'Narsingdi Sadar', 'Palash', 'Raipura', 'Shibpur'],
        postOffices: [
          'Narsingdi Sadar - 1600',
          'Palash - 1610',
          'Shibpur - 1620',
          'Raipura - 1630',
          'Belabo - 1640',
          'Monohardi - 1650',
        ],
      },
      {
        name: 'Rajbari',
        upazilas: ['Baliakandi', 'Goalandaghat', 'Kalukhali', 'Pangsha', 'Rajbari Sadar'],
        postOffices: [
          'Rajbari Sadar - 7700',
          'Goalandaghat - 7710',
          'Pangsha - 7720',
          'Baliakandi - 7730',
        ],
      },
      {
        name: 'Shariatpur',
        upazilas: ['Bhedarganj', 'Damudya', 'Gosairhat', 'Naria', 'Shariatpur Sadar', 'Zajira'],
        postOffices: [
          'Shariatpur Sadar - 8000',
          'Zajira - 8010',
          'Naria - 8020',
          'Bhedarganj - 8030',
          'Damudya - 8040',
          'Gosairhat - 8050',
        ],
      },
      {
        name: 'Tangail',
        upazilas: [
          'Basail',
          'Bhuapur',
          'Delduar',
          'Dhanbari',
          'Ghatail',
          'Gopalpur',
          'Kalihati',
          'Madhupur',
          'Mirzapur',
          'Nagarpur',
          'Sakhipur',
          'Tangail Sadar',
        ],
        postOffices: [
          'Tangail Sadar - 1900',
          'Delduar - 1910',
          'Basail - 1920',
          'Sakhipur - 1950',
          'Mirzapur - 1940',
          'Nagarpur - 1936',
          'Kalihati - 1970',
          'Ghatail - 1980',
          'Madhupur - 1996',
          'Gopalpur - 1990',
          'Bhuapur - 1960',
        ],
      },
    ],
  },
  {
    name: 'Chattogram',
    districts: [
      {
        name: 'Bandarban',
        upazilas: ['Alikadam', 'Bandarban Sadar', 'Lama', 'Naikhongchhari', 'Rowangchhari', 'Ruma', 'Thanchi'],
        postOffices: [
          'Bandarban Sadar - 4600',
          'Roangchhari - 4610',
          'Ruma - 4620',
          'Thanchi - 4630',
          'Lama - 4641',
          'Alikadam - 4650',
          'Naikhongchhari - 4660',
        ],
      },
      {
        name: 'Brahmanbaria',
        upazilas: ['Akhaura', 'Ashuganj', 'Bancharampur', 'Bijoynagar', 'Brahmanbaria Sadar', 'Kasba', 'Nabinagar', 'Nasirnagar', 'Sarail'],
        postOffices: [
          'Brahmanbaria Sadar - 3400',
          'Ashuganj - 3402',
          'Sarail - 3430',
          'Nasirnagar - 3440',
          'Nabinagar - 3410',
          'Bancharampur - 3420',
          'Akhaura - 3450',
          'Kasba - 3460',
        ],
      },
      {
        name: 'Chandpur',
        upazilas: ['Chandpur Sadar', 'Faridganj', 'Haimchar', 'Haziganj', 'Kachua', 'Matlab Dakshin', 'Matlab Uttar', 'Shahrasti'],
        postOffices: [
          'Chandpur Sadar - 3600',
          'Faridganj - 3650',
          'Haimchar - 3660',
          'Haziganj - 3610',
          'Shahrasti - 3620',
          'Kachua - 3630',
          'Matlab - 3640',
        ],
      },
      {
        name: 'Chattogram',
        upazilas: [
          'Anwara',
          'Banshkhali',
          'Boalkhali',
          'Chandanaish',
          'Chattogram Sadar',
          'Double Mooring',
          'Fatikchhari',
          'Halishahar',
          'Hathazari',
          'Karnaphuli',
          'Khulshi',
          'Kotwali',
          'Lohagara',
          'Mirsharai',
          'Pahartali',
          'Panchlaish',
          'Patenga',
          'Patiya',
          'Rangunia',
          'Raozan',
          'Sandwip',
          'Satkania',
          'Sitakunda',
        ],
        postOffices: [
          'Chattogram GPO - 4000',
          'Agrabad - 4100',
          'Pahartali - 4202',
          'Patenga - 4204',
          'Nasirabad - 4210',
          'Halishahar - 4216',
          'Sitakunda - 4310',
          'Mirsharai - 4320',
          'Hathazari - 4330',
          'Raozan - 4340',
          'Fatikchhari - 4350',
          'Boalkhali - 4366',
          'Patiya - 4370',
          'Anwara - 4376',
          'Satkania - 4386',
        ],
      },
      {
        name: "Cox's Bazar",
        upazilas: ['Chakaria', "Cox's Bazar Sadar", 'Eidgaon', 'Kutubdia', 'Maheshkhali', 'Pekua', 'Ramu', 'Teknaf', 'Ukhia'],
        postOffices: [
          "Cox's Bazar Sadar - 4700",
          'Ramu - 4730',
          'Chakaria - 4740',
          'Ukhia - 4750',
          'Teknaf - 4760',
          'Maheshkhali - 4710',
          'Kutubdia - 4720',
        ],
      },
      {
        name: 'Cumilla',
        upazilas: [
          'Barura',
          'Brahmanpara',
          'Burichang',
          'Chandina',
          'Chauddagram',
          'Cumilla Adarsha Sadar',
          'Cumilla Sadar Dakshin',
          'Daudkandi',
          'Debidwar',
          'Homna',
          'Laksam',
          'Lalmai',
          'Manoharganj',
          'Meghna',
          'Muradnagar',
          'Nangalkot',
          'Titas',
        ],
        postOffices: [
          'Cumilla Sadar - 3500',
          'Cantonment - 3501',
          'Daudkandi - 3516',
          'Chandina - 3510',
          'Burichang - 3520',
          'Brahmanpara - 3526',
          'Debidwar - 3530',
          'Muradnagar - 3540',
          'Homna - 3546',
          'Chauddagram - 3550',
          'Barura - 3560',
          'Laksam - 3570',
          'Nangalkot - 3580',
        ],
      },
      {
        name: 'Feni',
        upazilas: ['Chhagalnaiya', 'Daganbhuiyan', 'Feni Sadar', 'Fulgazi', 'Parshuram', 'Sonagazi'],
        postOffices: [
          'Feni Sadar - 3900',
          'Chhagalnaiya - 3910',
          'Parshuram - 3940',
          'Fulgazi - 3942',
          'Daganbhuiyan - 3920',
          'Sonagazi - 3930',
        ],
      },
      {
        name: 'Khagrachhari',
        upazilas: ['Dighinala', 'Guimara', 'Khagrachhari Sadar', 'Lakshmichhari', 'Mahalchhari', 'Manikchhari', 'Matiranga', 'Panchhari', 'Ramgarh'],
        postOffices: [
          'Khagrachhari Sadar - 4400',
          'Matiranga - 4450',
          'Ramgarh - 4440',
          'Manikchhari - 4460',
          'Mahalchhari - 4430',
          'Panchhari - 4410',
          'Dighinala - 4420',
        ],
      },
      {
        name: 'Lakshmipur',
        upazilas: ['Kamalnagar', 'Lakshmipur Sadar', 'Raipur', 'Ramganj', 'Ramgati'],
        postOffices: [
          'Lakshmipur Sadar - 3700',
          'Raipur - 3710',
          'Ramganj - 3720',
          'Ramgati - 3730',
        ],
      },
      {
        name: 'Noakhali',
        upazilas: ['Begumganj', 'Chatkhil', 'Companiganj', 'Hatiya', 'Kabirhat', 'Noakhali Sadar', 'Senbagh', 'Sonaimuri', 'Subarnachar'],
        postOffices: [
          'Noakhali Sadar - 3800',
          'Maijdee Court - 3800',
          'Begumganj - 3820',
          'Sonaimuri - 3827',
          'Chatkhil - 3870',
          'Senbagh - 3860',
          'Companiganj - 3850',
          'Hatiya - 3890',
        ],
      },
      {
        name: 'Rangamati',
        upazilas: ['Baghaichhari', 'Barkal', 'Belaichhari', 'Juraichhari', 'Kaptai', 'Kawkhali', 'Langadu', 'Naniarchar', 'Rajasthali', 'Rangamati Sadar'],
        postOffices: [
          'Rangamati Sadar - 4500',
          'Kaptai - 4530',
          'Kawkhali - 4510',
          'Naniarchar - 4520',
          'Langadu - 4580',
          'Baghaichhari - 4590',
        ],
      },
    ],
  },
  {
    name: 'Rajshahi',
    districts: [
      {
        name: 'Bogura',
        upazilas: [
          'Adamdighi',
          'Bogura Sadar',
          'Dhunat',
          'Dhupchanchia',
          'Gabtali',
          'Kahaloo',
          'Nandigram',
          'Sariakandi',
          'Shajahanpur',
          'Sherpur',
          'Shibganj',
          'Sonatala',
        ],
        postOffices: [
          'Bogura Sadar - 5800',
          'Sherpur - 5840',
          'Gabtali - 5820',
          'Shibganj - 5810',
          'Sonatala - 5826',
          'Sariakandi - 5830',
          'Dhunat - 5850',
          'Nandigram - 5860',
          'Kahaloo - 5870',
          'Dhupchanchia - 5880',
          'Adamdighi - 5890',
        ],
      },
      {
        name: 'Chapainawabganj',
        upazilas: ['Bholahat', 'Chapainawabganj Sadar', 'Gomastapur', 'Nachole', 'Shibganj'],
        postOffices: [
          'Chapainawabganj Sadar - 6300',
          'Shibganj - 6340',
          'Gomastapur - 6320',
          'Nachole - 6310',
          'Bholahat - 6330',
        ],
      },
      {
        name: 'Joypurhat',
        upazilas: ['Akkelpur', 'Joypurhat Sadar', 'Kalai', 'Khetlal', 'Panchbibi'],
        postOffices: [
          'Joypurhat Sadar - 5900',
          'Panchbibi - 5910',
          'Khetlal - 5920',
          'Kalai - 5930',
          'Akkelpur - 5940',
        ],
      },
      {
        name: 'Naogaon',
        upazilas: ['Atrai', 'Badalgachhi', 'Dhamoirhat', 'Manda', 'Mahadebpur', 'Naogaon Sadar', 'Niamatpur', 'Patnitala', 'Porsha', 'Raninagar', 'Sapahar'],
        postOffices: [
          'Naogaon Sadar - 6500',
          'Raninagar - 6590',
          'Atrai - 6596',
          'Manda - 6550',
          'Mahadebpur - 6530',
          'Badalgachhi - 6570',
          'Patnitala - 6540',
          'Dhamoirhat - 6580',
        ],
      },
      {
        name: 'Natore',
        upazilas: ['Bagatipara', 'Baraigram', 'Gurudaspur', 'Lalpur', 'Naldanga', 'Natore Sadar', 'Singra'],
        postOffices: [
          'Natore Sadar - 6400',
          'Singra - 6450',
          'Gurudaspur - 6440',
          'Baraigram - 6430',
          'Lalpur - 6420',
          'Bagatipara - 6410',
        ],
      },
      {
        name: 'Pabna',
        upazilas: ['Atgharia', 'Bera', 'Bhangura', 'Chatmohar', 'Faridpur', 'Ishwardi', 'Pabna Sadar', 'Santhia', 'Sujanagar'],
        postOffices: [
          'Pabna Sadar - 6600',
          'Ishwardi - 6620',
          'Chatmohar - 6630',
          'Bhangura - 6640',
          'Atgharia - 6610',
          'Santhia - 6670',
          'Bera - 6680',
          'Sujanagar - 6660',
        ],
      },
      {
        name: 'Rajshahi',
        upazilas: ['Bagha', 'Bagmara', 'Boalia', 'Charghat', 'Durgapur', 'Godagari', 'Mohanpur', 'Motihar', 'Paba', 'Puthia', 'Rajpara', 'Shah Makhdum', 'Tanore'],
        postOffices: [
          'Rajshahi GPO - 6000',
          'Boalia - 6100',
          'Rajshahi University - 6205',
          'Paba - 6210',
          'Godagari - 6290',
          'Tanore - 6230',
          'Mohanpur - 6220',
          'Bagmara - 6250',
          'Puthia - 6260',
          'Charghat - 6270',
          'Bagha - 6280',
        ],
      },
      {
        name: 'Sirajganj',
        upazilas: ['Belkuchi', 'Chauhali', 'Kamarkhanda', 'Kazipur', 'Raiganj', 'Shahjadpur', 'Sirajganj Sadar', 'Tarash', 'Ullahpara'],
        postOffices: [
          'Sirajganj Sadar - 6700',
          'Kazipur - 6710',
          'Raiganj - 6720',
          'Tarash - 6780',
          'Ullahpara - 6760',
          'Shahjadpur - 6770',
          'Belkuchi - 6740',
          'Kamarkhanda - 6730',
        ],
      },
    ],
  },
  {
    name: 'Khulna',
    districts: [
      {
        name: 'Bagerhat',
        upazilas: ['Bagerhat Sadar', 'Chitalmari', 'Fakirhat', 'Kachua', 'Mollahat', 'Mongla', 'Morrelganj', 'Rampal', 'Sarankhola'],
        postOffices: [
          'Bagerhat Sadar - 9300',
          'Kachua - 9310',
          'Morrelganj - 9320',
          'Sarankhola - 9330',
          'Rampal - 9340',
          'Mongla - 9350',
          'Fakirhat - 9370',
          'Mollahat - 9380',
        ],
      },
      {
        name: 'Chuadanga',
        upazilas: ['Alamdanga', 'Chuadanga Sadar', 'Damurhuda', 'Jibannagar'],
        postOffices: [
          'Chuadanga Sadar - 7200',
          'Alamdanga - 7210',
          'Damurhuda - 7220',
          'Jibannagar - 7230',
        ],
      },
      {
        name: 'Jashore',
        upazilas: ['Abhaynagar', 'Bagherpara', 'Chaugachha', 'Jashore Sadar', 'Jhikargachha', 'Keshabpur', 'Manirampur', 'Sharsha'],
        postOffices: [
          'Jashore Sadar - 7400',
          'Chaugachha - 7410',
          'Jhikargachha - 7420',
          'Sharsha - 7430',
          'Benapole - 7431',
          'Manirampur - 7440',
          'Keshabpur - 7450',
          'Abhaynagar - 7460',
          'Bagherpara - 7470',
        ],
      },
      {
        name: 'Jhenaidah',
        upazilas: ['Harinakunda', 'Jhenaidah Sadar', 'Kaliganj', 'Kotchandpur', 'Maheshpur', 'Shailkupa'],
        postOffices: [
          'Jhenaidah Sadar - 7300',
          'Harinakunda - 7310',
          'Shailkupa - 7320',
          'Kotchandpur - 7330',
          'Maheshpur - 7340',
          'Kaliganj - 7350',
        ],
      },
      {
        name: 'Khulna',
        upazilas: ['Batiaghata', 'Dacope', 'Daulatpur', 'Dighalia', 'Dumuria', 'Khalishpur', 'Khan Jahan Ali', 'Khulna Sadar', 'Koyra', 'Paikgachha', 'Phultala', 'Rupsha', 'Sonadanga', 'Terokhada'],
        postOffices: [
          'Khulna GPO - 9000',
          'Sonadanga - 9100',
          'Khalishpur - 9000',
          'Daulatpur - 9202',
          'Phultala - 9210',
          'Dighalia - 9220',
          'Terokhada - 9230',
          'Rupsha - 9240',
          'Dumuria - 9250',
          'Batiaghata - 9260',
          'Paikgachha - 9280',
        ],
      },
      {
        name: 'Kushtia',
        upazilas: ['Bheramara', 'Daulatpur', 'Khoksa', 'Kumarkhali', 'Kushtia Sadar', 'Mirpur'],
        postOffices: [
          'Kushtia Sadar - 7000',
          'Kumarkhali - 7010',
          'Khoksa - 7020',
          'Mirpur - 7030',
          'Bheramara - 7040',
          'Daulatpur - 7050',
        ],
      },
      {
        name: 'Magura',
        upazilas: ['Magura Sadar', 'Mohammadpur', 'Shalikha', 'Sreepur'],
        postOffices: [
          'Magura Sadar - 7600',
          'Sreepur - 7610',
          'Shalikha - 7620',
          'Mohammadpur - 7630',
        ],
      },
      {
        name: 'Meherpur',
        upazilas: ['Gangni', 'Meherpur Sadar', 'Mujibnagar'],
        postOffices: [
          'Meherpur Sadar - 7100',
          'Gangni - 7110',
          'Mujibnagar - 7102',
        ],
      },
      {
        name: 'Narail',
        upazilas: ['Kalia', 'Lohagara', 'Narail Sadar'],
        postOffices: [
          'Narail Sadar - 7500',
          'Lohagara - 7510',
          'Kalia - 7520',
        ],
      },
      {
        name: 'Satkhira',
        upazilas: ['Assasuni', 'Debhata', 'Kalaroa', 'Kaliganj', 'Satkhira Sadar', 'Shyamnagar', 'Tala'],
        postOffices: [
          'Satkhira Sadar - 9400',
          'Kalaroa - 9410',
          'Tala - 9420',
          'Debhata - 9430',
          'Kaliganj - 9440',
          'Shyamnagar - 9450',
          'Assasuni - 9460',
        ],
      },
    ],
  },
  {
    name: 'Barishal',
    districts: [
      {
        name: 'Barguna',
        upazilas: ['Amtali', 'Bamna', 'Barguna Sadar', 'Betagi', 'Patharghata', 'Taltali'],
        postOffices: [
          'Barguna Sadar - 8700',
          'Amtali - 8710',
          'Patharghata - 8720',
          'Bamna - 8730',
          'Betagi - 8740',
        ],
      },
      {
        name: 'Barishal',
        upazilas: ['Agailjhara', 'Babuganj', 'Bakerganj', 'Banaripara', 'Barishal Sadar', 'Gaurnadi', 'Hizla', 'Mehendiganj', 'Muladi', 'Wazirpur'],
        postOffices: [
          'Barishal GPO - 8200',
          'Babuganj - 8210',
          'Wazirpur - 8220',
          'Gaurnadi - 8230',
          'Agailjhara - 8240',
          'Muladi - 8250',
          'Hizla - 8260',
          'Mehendiganj - 8270',
          'Bakerganj - 8280',
          'Banaripara - 8530',
        ],
      },
      {
        name: 'Bhola',
        upazilas: ['Bhola Sadar', 'Burhanuddin', 'Char Fasson', 'Daulatkhan', 'Lalmohan', 'Manpura', 'Tazumuddin'],
        postOffices: [
          'Bhola Sadar - 8300',
          'Daulatkhan - 8310',
          'Burhanuddin - 8320',
          'Lalmohan - 8330',
          'Char Fasson - 8340',
          'Tazumuddin - 8350',
        ],
      },
      {
        name: 'Jhalokati',
        upazilas: ['Jhalokati Sadar', 'Kathalia', 'Nalchity', 'Rajapur'],
        postOffices: [
          'Jhalokati Sadar - 8400',
          'Nalchity - 8420',
          'Rajapur - 8410',
          'Kathalia - 8430',
        ],
      },
      {
        name: 'Patuakhali',
        upazilas: ['Bauphal', 'Dashmina', 'Dumki', 'Galachipa', 'Kalapara', 'Mirzaganj', 'Patuakhali Sadar', 'Rangabali'],
        postOffices: [
          'Patuakhali Sadar - 8600',
          'Dumki - 8602',
          'Mirzaganj - 8610',
          'Bauphal - 8620',
          'Dashmina - 8630',
          'Galachipa - 8640',
          'Kalapara - 8650',
        ],
      },
      {
        name: 'Pirojpur',
        upazilas: ['Bhandaria', 'Indurkani', 'Kawkhali', 'Mathbaria', 'Nazirpur', 'Nesarabad', 'Pirojpur Sadar'],
        postOffices: [
          'Pirojpur Sadar - 8500',
          'Nazirpur - 8540',
          'Nesarabad - 8520',
          'Kawkhali - 8510',
          'Bhandaria - 8550',
          'Mathbaria - 8560',
        ],
      },
    ],
  },
  {
    name: 'Sylhet',
    districts: [
      {
        name: 'Habiganj',
        upazilas: ['Ajmiriganj', 'Bahubal', 'Baniyachong', 'Chunarughat', 'Habiganj Sadar', 'Lakhai', 'Madhabpur', 'Nabiganj', 'Shaistaganj'],
        postOffices: [
          'Habiganj Sadar - 3300',
          'Shaistaganj - 3301',
          'Bahubal - 3310',
          'Chunarughat - 3320',
          'Madhabpur - 3330',
          'Lakhai - 3340',
          'Baniyachong - 3350',
          'Ajmiriganj - 3360',
          'Nabiganj - 3370',
        ],
      },
      {
        name: 'Moulvibazar',
        upazilas: ['Barlekha', 'Juri', 'Kamalganj', 'Kulaura', 'Moulvibazar Sadar', 'Rajnagar', 'Sreemangal'],
        postOffices: [
          'Moulvibazar Sadar - 3200',
          'Sreemangal - 3210',
          'Kamalganj - 3220',
          'Kulaura - 3230',
          'Rajnagar - 3240',
          'Barlekha - 3250',
          'Juri - 3251',
        ],
      },
      {
        name: 'Sunamganj',
        upazilas: ['Bishwamvarpur', 'Chhatak', 'Dakshin Sunamganj', 'Derai', 'Dharmapasha', 'Dowarabazar', 'Jagannathpur', 'Jamalganj', 'Shalla', 'Sunamganj Sadar', 'Tahirpur'],
        postOffices: [
          'Sunamganj Sadar - 3000',
          'Chhatak - 3080',
          'Jagannathpur - 3060',
          'Derai - 3040',
          'Tahirpur - 3030',
          'Dharmapasha - 3050',
          'Jamalganj - 3020',
        ],
      },
      {
        name: 'Sylhet',
        upazilas: ['Balaganj', 'Beanibazar', 'Bishwanath', 'Companiganj', 'Dakshin Surma', 'Fenchuganj', 'Golapganj', 'Gowainghat', 'Jaintiapur', 'Kanaighat', 'Osmani Nagar', 'Sylhet Sadar', 'Zakiganj'],
        postOffices: [
          'Sylhet GPO - 3100',
          'Zindabazar - 3100',
          'Amberkhana - 3100',
          'Shahjalal Upashahar - 3100',
          'Dakshin Surma - 3101',
          'Golapganj - 3160',
          'Beanibazar - 3170',
          'Zakiganj - 3190',
          'Bishwanath - 3130',
          'Fenchuganj - 3116',
          'Gowainghat - 3150',
          'Jaintiapur - 3156',
        ],
      },
    ],
  },
  {
    name: 'Rangpur',
    districts: [
      {
        name: 'Dinajpur',
        upazilas: ['Birampur', 'Birganj', 'Biral', 'Bochaganj', 'Chirirbandar', 'Dinajpur Sadar', 'Fulbari', 'Ghoraghat', 'Hakimpur', 'Kaharole', 'Khansama', 'Nawabganj', 'Parbatipur'],
        postOffices: [
          'Dinajpur Sadar - 5200',
          'Biral - 5210',
          'Bochaganj - 5216',
          'Birganj - 5220',
          'Kaharole - 5226',
          'Khansama - 5230',
          'Chirirbandar - 5240',
          'Parbatipur - 5250',
          'Fulbari - 5260',
          'Birampur - 5266',
          'Hakimpur - 5270',
        ],
      },
      {
        name: 'Gaibandha',
        upazilas: ['Fulchhari', 'Gaibandha Sadar', 'Gobindaganj', 'Palashbari', 'Sadullapur', 'Saghata', 'Sundarganj'],
        postOffices: [
          'Gaibandha Sadar - 5700',
          'Sadullapur - 5710',
          'Sundarganj - 5720',
          'Palashbari - 5730',
          'Gobindaganj - 5740',
          'Saghata - 5750',
          'Fulchhari - 5760',
        ],
      },
      {
        name: 'Kurigram',
        upazilas: ['Bhurungamari', 'Char Rajibpur', 'Chilmari', 'Kurigram Sadar', 'Nageshwari', 'Phulbari', 'Rajarhat', 'Raomari', 'Ulipur'],
        postOffices: [
          'Kurigram Sadar - 5600',
          'Rajarhat - 5610',
          'Ulipur - 5620',
          'Chilmari - 5630',
          'Raomari - 5640',
          'Nageshwari - 5660',
          'Bhurungamari - 5670',
        ],
      },
      {
        name: 'Lalmonirhat',
        upazilas: ['Aditmari', 'Hatibandha', 'Kaliganj', 'Lalmonirhat Sadar', 'Patgram'],
        postOffices: [
          'Lalmonirhat Sadar - 5500',
          'Aditmari - 5510',
          'Kaliganj - 5520',
          'Hatibandha - 5530',
          'Patgram - 5540',
        ],
      },
      {
        name: 'Nilphamari',
        upazilas: ['Dimla', 'Domar', 'Jaldhaka', 'Kishoreganj', 'Nilphamari Sadar', 'Saidpur'],
        postOffices: [
          'Nilphamari Sadar - 5300',
          'Saidpur - 5310',
          'Kishoreganj - 5320',
          'Jaldhaka - 5330',
          'Domar - 5340',
          'Dimla - 5350',
        ],
      },
      {
        name: 'Panchagarh',
        upazilas: ['Atwari', 'Boda', 'Debiganj', 'Panchagarh Sadar', 'Tetulia'],
        postOffices: [
          'Panchagarh Sadar - 5000',
          'Boda - 5010',
          'Debiganj - 5020',
          'Tetulia - 5030',
          'Atwari - 5040',
        ],
      },
      {
        name: 'Rangpur',
        upazilas: ['Badarganj', 'Gangachhara', 'Kaunia', 'Mithapukur', 'Pirgachha', 'Pirganj', 'Rangpur Sadar', 'Taraganj'],
        postOffices: [
          'Rangpur GPO - 5400',
          'Gangachhara - 5410',
          'Taraganj - 5420',
          'Badarganj - 5430',
          'Kaunia - 5440',
          'Pirgachha - 5450',
          'Mithapukur - 5460',
          'Pirganj - 5470',
        ],
      },
      {
        name: 'Thakurgaon',
        upazilas: ['Baliadangi', 'Haripur', 'Pirganj', 'Ranisankail', 'Thakurgaon Sadar'],
        postOffices: [
          'Thakurgaon Sadar - 5100',
          'Pirganj - 5110',
          'Ranisankail - 5120',
          'Haripur - 5130',
          'Baliadangi - 5140',
        ],
      },
    ],
  },
  {
    name: 'Mymensingh',
    districts: [
      {
        name: 'Jamalpur',
        upazilas: ['Baksiganj', 'Dewanganj', 'Islampur', 'Jamalpur Sadar', 'Madarganj', 'Melandaha', 'Sarishabari'],
        postOffices: [
          'Jamalpur Sadar - 2000',
          'Melandaha - 2010',
          'Islampur - 2020',
          'Dewanganj - 2030',
          'Madarganj - 2040',
          'Sarishabari - 2050',
        ],
      },
      {
        name: 'Mymensingh',
        upazilas: ['Bhaluka', 'Dhobaura', 'Fulbaria', 'Gafargaon', 'Gauripur', 'Haluaghat', 'Ishwarganj', 'Mymensingh Sadar', 'Muktagachha', 'Nandail', 'Phulpur', 'Tarakanda', 'Trishal'],
        postOffices: [
          'Mymensingh GPO - 2200',
          'BAU Campus - 2202',
          'Muktagachha - 2210',
          'Trishal - 2220',
          'Gafargaon - 2230',
          'Bhaluka - 2240',
          'Phulpur - 2250',
          'Haluaghat - 2260',
          'Gauripur - 2270',
          'Ishwarganj - 2280',
          'Nandail - 2290',
        ],
      },
      {
        name: 'Netrokona',
        upazilas: ['Atpara', 'Barhatta', 'Durgapur', 'Kalmakanda', 'Kendua', 'Khaliajuri', 'Madan', 'Mohanganj', 'Netrokona Sadar', 'Purbadhala'],
        postOffices: [
          'Netrokona Sadar - 2400',
          'Purbadhala - 2410',
          'Durgapur - 2420',
          'Kalmakanda - 2430',
          'Barhatta - 2440',
          'Mohanganj - 2446',
          'Atpara - 2470',
          'Kendua - 2480',
          'Madan - 2490',
        ],
      },
      {
        name: 'Sherpur',
        upazilas: ['Jhenaigati', 'Nakla', 'Nalitabari', 'Sherpur Sadar', 'Sreebardi'],
        postOffices: [
          'Sherpur Sadar - 2100',
          'Nakla - 2150',
          'Nalitabari - 2110',
          'Jhenaigati - 2120',
          'Sreebardi - 2130',
        ],
      },
    ],
  },
];

const LOCATION_ALIASES: Record<string, string> = {
  chittagong: 'Chattogram',
  barisal: 'Barishal',
  bogra: 'Bogura',
  comilla: 'Cumilla',
  jessore: 'Jashore',
  netrakona: 'Netrokona',
  cox: "Cox's Bazar",
};

export function normalizeBdName(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return LOCATION_ALIASES[trimmed.toLowerCase()] || trimmed;
}

export function formatPostOfficeDisplay(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  const parenMatch = clean.match(/^(.+?)\s*\((\d{4})\)$/);
  if (parenMatch) {
    return `${parenMatch[1].trim()} - ${parenMatch[2]}`;
  }
  const dashMatch = clean.match(/^(.+?)\s*-\s*(\d{4})$/);
  if (dashMatch) {
    return `${dashMatch[1].trim()} - ${dashMatch[2]}`;
  }
  return clean;
}

export function getBdDivisionNames(): string[] {
  return BD_DIVISIONS.map((d) => d.name);
}

export function getBdDistrictsForDivision(divisionName: string): BdDistrictData[] {
  const norm = normalizeBdName(divisionName).toLowerCase();
  const found = BD_DIVISIONS.find((d) => d.name.toLowerCase() === norm);
  return found ? found.districts : [];
}

export function getBdUpazilasForDistrict(divisionName: string, districtName: string): string[] {
  const districts = getBdDistrictsForDivision(divisionName);
  const normDist = normalizeBdName(districtName).toLowerCase();
  const dist = districts.find((d) => d.name.toLowerCase() === normDist);
  if (dist) return dist.upazilas;
  for (const div of BD_DIVISIONS) {
    const match = div.districts.find((d) => d.name.toLowerCase() === normDist);
    if (match) return match.upazilas;
  }
  return [];
}

export function getBdPostOfficesForDistrict(divisionName: string, districtName: string): string[] {
  const districts = getBdDistrictsForDivision(divisionName);
  const normDist = normalizeBdName(districtName).toLowerCase();
  const dist = districts.find((d) => d.name.toLowerCase() === normDist);
  if (dist) return dist.postOffices;
  for (const div of BD_DIVISIONS) {
    const match = div.districts.find((d) => d.name.toLowerCase() === normDist);
    if (match) return match.postOffices;
  }
  return [];
}

export function formatBdLocationString(parts: {
  postOffice?: string;
  upazila?: string;
  district?: string;
  division?: string;
  fallbackLocation?: string;
}): string {
  const ordered = [
    formatPostOfficeDisplay(parts.postOffice || ''),
    (parts.upazila || '').trim(),
    (parts.district || '').trim(),
    (parts.division || '').trim(),
  ].filter(Boolean);
  if (ordered.length > 0) return ordered.join(', ');
  return (parts.fallbackLocation || '').trim() || 'Not provided';
}

export function inferBdFieldsFromLocation(location: string): {
  division: string;
  district: string;
  upazila: string;
  postOffice: string;
} {
  const clean = (location || '').trim();
  if (!clean || clean === 'Not provided' || clean.toLowerCase() === 'bangladesh') {
    return { division: '', district: '', upazila: '', postOffice: '' };
  }
  const tokens = clean
    .split(',')
    .map((t) => normalizeBdName(t))
    .filter((t) => t && t.toLowerCase() !== 'bangladesh');

  let division = '';
  let district = '';
  let upazila = '';
  let postOffice = '';

  for (const div of BD_DIVISIONS) {
    if (tokens.some((t) => t.toLowerCase() === div.name.toLowerCase())) {
      division = div.name;
    }
    for (const dist of div.districts) {
      if (tokens.some((t) => t.toLowerCase() === dist.name.toLowerCase())) {
        district = dist.name;
        if (!division) division = div.name;
        for (const upa of dist.upazilas) {
          if (tokens.some((t) => t.toLowerCase() === upa.toLowerCase())) {
            upazila = upa;
            break;
          }
        }
      }
    }
  }
  if (tokens.length >= 4 && !postOffice) {
    postOffice = formatPostOfficeDisplay(tokens[0]);
  } else {
    const codeToken = tokens.find((t) => /\b\d{4}\b/.test(t));
    if (codeToken) {
      postOffice = formatPostOfficeDisplay(codeToken);
    }
  }
  return { division, district, upazila, postOffice };
}
