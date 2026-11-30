import { Injectable, signal } from '@angular/core';

export type AppLanguage = 'en' | 'es' | 'fr';

@Injectable({ providedIn: 'root' })
export class LocalizationService {
  readonly currentLanguage = signal<AppLanguage>('en');

  private readonly en: Record<string, string> = {
    // ARB base keys from Flutter app
    'appTitle': 'Neighbor Services',
    'activityHistory': 'Activity History',
    'noActivityFound': 'No activity history found.',
    'retry': 'Retry',
    'loading': 'Loading...',
    'error': 'Error',
    'profileUpdated': 'Profile updated successfully',
    'failedToUpdateProfile': 'Failed to update profile',
    'login': 'Login',
    'register': 'Register',
    'email': 'Email',
    'password': 'Password',
    'requiredField': 'This field is required',

    // App core feature keys
    'welcome': 'Welcome to Neighbor Services',
    'searchPlaceholder': 'Search services, specialists, repairs...',
    'emergencySOS': 'Emergency SOS Dispatch',
    'proposals': 'Proposals',
    'appointments': 'Appointments',
    'wallet': 'Wallet',
    'notifications': 'Notifications',
    'disputes': 'Dispute Center',
    'settings': 'Settings',
    'signOut': 'Sign Out',
    'bookSpecialist': 'Book Specialist',
    'verifiedPro': 'Verified Specialist',
    'activeTasks': 'Active Tasks',
    'onTheWay': 'On The Way',
    'arrived': 'Arrived',
    'completed': 'Completed',
    'proofOfWork': 'Proof of Work',
    'voiceSearch': 'Voice Search',
    'biometricAccess': 'Biometric Access'
  };

  private readonly es: Record<string, string> = {
    // ARB base keys from Flutter app
    'appTitle': 'Servicio de Vecinos',
    'activityHistory': 'Historial de Actividad',
    'noActivityFound': 'No se encontró historial de actividad.',
    'retry': 'Reintentar',
    'loading': 'Cargando...',
    'error': 'Error',
    'profileUpdated': 'Perfil actualizado con éxito',
    'failedToUpdateProfile': 'Error al actualizar el perfil',
    'login': 'Iniciar Sesión',
    'register': 'Registrarse',
    'email': 'Correo electrónico',
    'password': 'Contraseña',
    'requiredField': 'Este campo es obligatorio',

    // App core feature keys
    'welcome': 'Bienvenido a Neighbor Services',
    'searchPlaceholder': 'Buscar servicios, especialistas, reparaciones...',
    'emergencySOS': 'Despacho de Emergencia SOS',
    'proposals': 'Propuestas',
    'appointments': 'Citas',
    'wallet': 'Billetera',
    'notifications': 'Notificaciones',
    'disputes': 'Centro de Disputas',
    'settings': 'Configuración',
    'signOut': 'Cerrar Sesión',
    'bookSpecialist': 'Reservar Especialista',
    'verifiedPro': 'Especialista Verificado',
    'activeTasks': 'Tareas Activas',
    'onTheWay': 'En Camino',
    'arrived': 'Ha llegado',
    'completed': 'Completado',
    'proofOfWork': 'Prueba de Trabajo',
    'voiceSearch': 'Búsqueda por Voz',
    'biometricAccess': 'Acceso Biométrico'
  };

  private readonly fr: Record<string, string> = {
    'appTitle': 'Services de Voisins',
    'activityHistory': 'Historique des Activités',
    'noActivityFound': 'Aucun historique d’activité trouvé.',
    'retry': 'Réessayer',
    'loading': 'Chargement...',
    'error': 'Erreur',
    'profileUpdated': 'Profil mis à jour avec succès',
    'failedToUpdateProfile': 'Échec de la mise à jour du profil',
    'login': 'Connexion',
    'register': 'S’inscrire',
    'email': 'E-mail',
    'password': 'Mot de passe',
    'requiredField': 'Ce champ est obligatoire',

    'welcome': 'Bienvenue sur Neighbor Services',
    'searchPlaceholder': 'Rechercher des services, spécialistes, réparations...',
    'emergencySOS': 'Dépêche d’Urgence SOS',
    'proposals': 'Devis',
    'appointments': 'Rendez-vous',
    'wallet': 'Portefeuille',
    'notifications': 'Notifications',
    'disputes': 'Centre de Litiges',
    'settings': 'Paramètres',
    'signOut': 'Déconnexion',
    'bookSpecialist': 'Réserver un Spécialiste',
    'verifiedPro': 'Spécialiste Vérifié',
    'activeTasks': 'Tâches Actives',
    'onTheWay': 'En Route',
    'arrived': 'Arrivé',
    'completed': 'Terminé',
    'proofOfWork': 'Preuve de Travail',
    'voiceSearch': 'Recherche Vocale',
    'biometricAccess': 'Accès Biométrique'
  };

  constructor() {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('ns_lang') as AppLanguage;
      if (saved === 'en' || saved === 'es' || saved === 'fr') {
        this.currentLanguage.set(saved);
      }
    }
  }

  setLanguage(lang: AppLanguage): void {
    this.currentLanguage.set(lang);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('ns_lang', lang);
    }
  }

  translate(key: string): string {
    const lang = this.currentLanguage();
    const dict = lang === 'es' ? this.es : lang === 'fr' ? this.fr : this.en;
    return dict[key] || this.en[key] || key;
  }
}
