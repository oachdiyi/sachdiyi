import Navbar from './components/Navbar.jsx';
import Hero from './components/Hero.jsx';
import Hours from './components/Hours.jsx';
import Programs from './components/Programs.jsx';
import Supplements from './components/Supplements.jsx';
import Pricing from './components/Pricing.jsx';
import Location from './components/Location.jsx';
import Contact from './components/Contact.jsx';
import Footer from './components/Footer.jsx';
import useReveal from './hooks/useReveal.js';

export default function App() {
  useReveal();

  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <Hours />
        <Programs />
        <Supplements />
        <Pricing />
        <Location />
        <Contact />
      </main>
      <Footer />
    </>
  );
}
