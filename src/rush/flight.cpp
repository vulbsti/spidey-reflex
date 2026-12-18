// Position above the roof deck in metres. Time in seconds. A roof jump
// extends the normal arc to the far parapet if takeoff happened early.
extern "C" double jumpHeight(double t,double duration) {
    if(t<=0 || t>=duration) return 0;
    const double peak=duration<.85 ? 2.10 : 2.55;
    return peak*4*t*(duration-t)/(duration*duration);
}
// Tangent entry and exit, with a taut circular cable through the trough.
// The outer quarters ease the runner down from and up onto the parapets.
extern "C" double swingHeight(double phase, double length) {
    if(phase<=0 || phase>=1) return 0;
    double u=phase*2-1;
    double radius=length*.79;
    double x=u*length*.5;
    double drop=__builtin_sqrt(radius*radius-x*x)-__builtin_sqrt(radius*radius-length*length*.25);
    double arch=1-u*u;
    return arch*(4.6-1.4*arch)-drop*arch;
}
extern "C" double approach(double x,double target,double dt) {
    const double k=dt*23;
    return target+(x-target)/(1+k+k*k*.5);
}
