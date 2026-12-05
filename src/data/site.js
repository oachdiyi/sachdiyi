// ============================================================
//  ملف الإعدادات المركزي — خليل جيم
//  عدّل كل المحتوى من هنا فقط: الاسم، الهاتف، العنوان، الأوقات،
//  الأسعار، البرامج، المكملات، وروابط التواصل الاجتماعي.
//  كل قيمة معلّمة كـ placeholder يجب استبدالها بالمعلومة الفعلية.
// ============================================================

export const site = {
  name: 'خليل جيم',
  nameLatin: 'Khalil Gym',
  city: 'الجزائر',
  tagline: 'قوة. انضباط. تحوّل.',
  heroTitle: 'خليل جيم',
  heroSubtitle:
    'هنا تبدأ رحلتك نحو القوة والانضباط والتحوّل الحقيقي. انضم إلى عائلة خليل جيم وابدأ رحلتك اليوم.',

  // ---------- التواصل ----------
  phone: {
    display: '0XXX XX XX XX', // placeholder — رقم الهاتف الفعلي
    tel: '+213000000000', // placeholder — الرقم بصيغة دولية بدون أصفار
    whatsapp: '213000000000', // placeholder — رقم واتساب بدون أصفار أوفواصل
  },
  address: 'العنوان الكامل هنا — مثال: شارع ديدوش مراد، الجزائر العاصمة (placeholder)',
  coords: {
    lat: 36.7538, // placeholder — إحداثيات تجريبية (الجزائر العاصمة)
    lng: 3.0588, // placeholder — استبدلهما بإحداثيات النادي الفعلية
  },

  // ---------- أوقات العمل ----------
  hours: {
    men: {
      label: 'الرجال',
      days: 'كل أيام الأسبوع',
      closedDays: [],
      from: '08:00 صباحاً',
      to: '21:00 مساءً',
    },
    women: {
      label: 'النساء',
      days: 'الأربعاء، الخميس، الجمعة، السبت، الأحد',
      closedDays: ['الاثنين', 'الثلاثاء'],
      from: '13:00',
      to: '16:00',
    },
  },

  // ---------- الأسعار (بالدينار الجزائري) ----------
  pricing: {
    men: [
      {
        id: 'men-no-shower',
        title: 'اشتراك بدون حمام',
        price: 1200,
        period: 'شهرياً',
        featured: false,
        features: ['دخول قاعة التدريب كل أيام الأسبوع', 'أوقات الرجال: من 08:00 صباحاً إلى 21:00 مساءً'],
      },
      {
        id: 'men-shower',
        title: 'اشتراك مع حمام',
        price: 1500,
        period: 'شهرياً',
        featured: true,
        features: ['كل مزايا الاشتراك بدون حمام', 'إضافة الاستحمام (الدوش) بعد التدريب'],
      },
    ],
    womenNote: 'اشتراكات النساء: يُحدَّد السعر حسب الخطة — تواصل معنا عبر الهاتف أو واتساب للحصول على التفاصيل.',
  },

  // ---------- برامج التدريب (placeholders) ----------
  trainingPrograms: [
    {
      id: 'muscle',
      title: 'بناء العضلات',
      desc: 'وصف تجريبي — استبدله بالبرنامج الفعلي عند توفره من المدرب.',
      image: '/images/program-muscle.svg',
    },
    {
      id: 'fat-loss',
      title: 'خسارة الدهون',
      desc: 'وصف تجريبي — استبدله بالبرنامج الفعلي عند توفره من المدرب.',
      image: '/images/program-fat.svg',
    },
    {
      id: 'fitness',
      title: 'اللياقة البدنية',
      desc: 'وصف تجريبي — استبدله بالبرنامج الفعلي عند توفره من المدرب.',
      image: '/images/program-fitness.svg',
    },
    {
      id: 'strength',
      title: 'القوة والتحمل',
      desc: 'وصف تجريبي — استبدله بالبرنامج الفعلي عند توفره من المدرب.',
      image: '/images/program-strength.svg',
    },
  ],

  // ---------- برامج التغذية (placeholders — تُضاف برامج المدرب الرسمية لاحقاً) ----------
  dietPrograms: [
    {
      id: 'diet-1',
      title: 'برنامج تغذية 1',
      desc: 'سيتم إضافة الخطة الغذائية الرسمية للمدرب هنا قريباً.',
      image: '/images/diet-1.svg',
      status: 'قريباً',
    },
    {
      id: 'diet-2',
      title: 'برنامج تغذية 2',
      desc: 'سيتم إضافة الخطة الغذائية الرسمية للمدرب هنا قريباً.',
      image: '/images/diet-2.svg',
      status: 'قريباً',
    },
    {
      id: 'diet-3',
      title: 'برنامج تغذية 3',
      desc: 'سيتم إضافة الخطة الغذائية الرسمية للمدرب هنا قريباً.',
      image: '/images/diet-3.svg',
      status: 'قريباً',
    },
  ],

  // ---------- المكملات (placeholders — أضف/عدّل/احذف من هنا) ----------
  supplementCategories: ['الكل', 'البروتين', 'الكرياتين', 'الفيتامينات', 'أخرى'],
  supplements: [
    {
      id: 1,
      name: 'بروتين — منتج 1',
      category: 'البروتين',
      desc: 'وصف تجريبي للمنتج — استبدله بالوصف الفعلي.',
      price: null, // null = السعر يُحدَّد عند الطلب
      image: '/images/supplement-1.svg',
    },
    {
      id: 2,
      name: 'كرياتين — منتج 1',
      category: 'الكرياتين',
      desc: 'وصف تجريبي للمنتج — استبدله بالوصف الفعلي.',
      price: null,
      image: '/images/supplement-2.svg',
    },
    {
      id: 3,
      name: 'فيتامينات — منتج 1',
      category: 'الفيتامينات',
      desc: 'وصف تجريبي للمنتج — استبدله بالوصف الفعلي.',
      price: null,
      image: '/images/supplement-3.svg',
    },
    {
      id: 4,
      name: 'مكمل آخر — منتج 1',
      category: 'أخرى',
      desc: 'وصف تجريبي للمنتج — استبدله بالوصف الفعلي.',
      price: null,
      image: '/images/supplement-4.svg',
    },
  ],

  // ---------- روابط التواصل الاجتماعي (placeholders) ----------
  socials: [
    { id: 'facebook', label: 'فيسبوك', url: 'https://facebook.com/xxxxx' },
    { id: 'instagram', label: 'إنستغرام', url: 'https://instagram.com/xxxxx' },
    { id: 'tiktok', label: 'تيك توك', url: 'https://tiktok.com/@xxxxx' },
  ],

  // ---------- روابط التنقل ----------
  nav: [
    { id: 'home', label: 'الرئيسية' },
    { id: 'hours', label: 'أوقات العمل' },
    { id: 'programs', label: 'البرامج' },
    { id: 'supplements', label: 'المكملات' },
    { id: 'pricing', label: 'الأسعار' },
    { id: 'location', label: 'الموقع' },
    { id: 'contact', label: 'اتصل بنا' },
  ],
};

export const formatPrice = (value) =>
  value == null ? 'السعر عند الطلب' : `${value.toLocaleString('ar-DZ')} دج`;

export const whatsappLink = (message) =>
  `https://wa.me/${site.phone.whatsapp}?text=${encodeURIComponent(message)}`;

export const mapsLink = () =>
  `https://www.google.com/maps/dir/?api=1&destination=${site.coords.lat},${site.coords.lng}`;

export const mapsEmbedSrc = () =>
  `https://www.google.com/maps?q=${site.coords.lat},${site.coords.lng}&output=embed`;
